import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { createRemoteJWKSet, jwtVerify } from "npm:jose@5.9.6";

const PROJECT="chuka-comrades-app";
const JWKS=createRemoteJWKSet(new URL("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com"));
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type, x-paystack-signature, paystack-signature","Access-Control-Allow-Methods":"POST, OPTIONS"};
const json=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{...cors,"Content-Type":"application/json"}});
const hex=(bytes:Uint8Array)=>[...bytes].map(x=>x.toString(16).padStart(2,"0")).join("");
async function sha256(value:string){return hex(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value))))}
async function encryptToken(value:string,secret:string){
 const raw=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(secret));
 const key=await crypto.subtle.importKey("raw",raw,{name:"AES-GCM"},false,["encrypt","decrypt"]);
 const iv=crypto.getRandomValues(new Uint8Array(12));
 const encrypted=await crypto.subtle.encrypt({name:"AES-GCM",iv},key,new TextEncoder().encode(value));
 return btoa(String.fromCharCode(...iv,...new Uint8Array(encrypted)));
}
async function decryptToken(value:string,secret:string){
 const bytes=Uint8Array.from(atob(value),c=>c.charCodeAt(0)),iv=bytes.slice(0,12),cipher=bytes.slice(12);
 const raw=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(secret));
 const key=await crypto.subtle.importKey("raw",raw,{name:"AES-GCM"},false,["decrypt"]);
 return new TextDecoder().decode(await crypto.subtle.decrypt({name:"AES-GCM",iv},key,cipher));
}
async function paystack(secret:string,path:string,body?:unknown){
 const response=await fetch("https://api.paystack.co"+path,{method:body?"POST":"GET",headers:{Authorization:"Bearer "+secret,"Content-Type":"application/json"},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(20000)});
 const data=await response.json().catch(()=>null);
 if(!response.ok||!data?.status)throw new Error(data?.message||"Paystack request failed");
 return data.data;
}
async function authenticate(req:Request){
 const token=req.headers.get("Authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];if(!token)return null;
 try{const v=await jwtVerify(token,JWKS,{issuer:"https://securetoken.google.com/"+PROJECT,audience:PROJECT,algorithms:["RS256"],clockTolerance:5});return typeof v.payload.sub==="string"?{uid:v.payload.sub,email:typeof v.payload.email==="string"?v.payload.email:""}:null}catch{return null}
}

async function startRefund(db:any,orderReference:string,secret:string){
 const {data:recovery,error}=await db.from("event_payment_recoveries").select("*").eq("order_reference",orderReference).maybeSingle();
 if(error||!recovery)throw new Error("Refund recovery record is missing for "+orderReference);
 if(["pending","processing","needs_attention","processed","failed"].includes(recovery.status))return recovery.status;
 const {error:claimError}=await db.rpc("set_event_payment_refund_status",{p_order_reference:orderReference,p_status:"initiating",p_refund_id:null,p_error:null});
 if(claimError)throw claimError;
 try{
  const refund=await paystack(secret,"/refund",{
   transaction:Number(recovery.paystack_transaction_id),currency:"KES",reference:recovery.refund_reference,
   customer_note:"Your Chuka Comrades event payment could not be fulfilled.",
   merchant_note:"Automatic recovery refund for "+orderReference+": "+recovery.reason
  });
  const state=String(refund?.status||"pending").toLowerCase().replaceAll("-","_");
  const allowed=["pending","processing","needs_attention","processed","failed"];
  const finalState=allowed.includes(state)?state:"pending";
  const {error:saveError}=await db.rpc("set_event_payment_refund_status",{
   p_order_reference:orderReference,p_status:finalState,p_refund_id:refund?.id?Number(refund.id):null,p_error:null
  });
  if(saveError)throw saveError;
  return finalState;
 }catch(error){
  // A network timeout can happen after Paystack created the refund. Reconcile by our
  // stable refund reference before recording an initiation failure or retrying.
  try{
   const found=await paystack(secret,"/refund?reference="+encodeURIComponent(recovery.refund_reference));
   const existing=Array.isArray(found)?found.find((r:any)=>r.reference===recovery.refund_reference):null;
   if(existing){
    const state=String(existing.status||"pending").toLowerCase().replaceAll("-","_");
    const allowed=["pending","processing","needs_attention","processed","failed"];
    const finalState=allowed.includes(state)?state:"pending";
    await db.rpc("set_event_payment_refund_status",{
     p_order_reference:orderReference,p_status:finalState,p_refund_id:existing.id?Number(existing.id):null,p_error:null
    });
    return finalState;
   }
  }catch{/* Reconciliation will be retried when Paystack sends another notification. */}
  const message=error instanceof Error?error.message:"Paystack refund request failed";
  await db.rpc("set_event_payment_refund_status",{
   p_order_reference:orderReference,p_status:"initiation_failed",p_refund_id:null,p_error:message.slice(0,500)
  });
  return "initiation_failed";
 }
}

async function issueTickets(db:any,order:any,txid:number,encryptionKey:string){
 const tickets=[];
 for(let i=0;i<order.quantity;i++){
  const raw=crypto.randomUUID().replaceAll("-","")+crypto.randomUUID().replaceAll("-","");
  tickets.push({ticket_code:"CH-"+crypto.randomUUID().slice(0,8).toUpperCase(),qr_token_hash:await sha256(raw),qr_token_ciphertext:await encryptToken(raw,encryptionKey),qr_token:raw});
 }
 const {data:completion,error}=await db.rpc("complete_event_ticket_order",{p_reference:order.reference,p_transaction_id:txid,p_tickets:tickets.map(t=>({ticket_code:t.ticket_code,qr_token_hash:t.qr_token_hash,qr_token_ciphertext:t.qr_token_ciphertext}))});
 if(error)throw error;
 if(completion?.refund_required){
  const refundStatus=await startRefund(db,order.reference,Deno.env.get("PAYSTACK_SECRET_KEY")||"");
  return {refund_required:true,refund_status:refundStatus,reason:completion.reason||"Ticket inventory is no longer available"};
 }
 if(completion?.already_completed){
  const {data:saved,error:savedError}=await db.from("event_tickets").select("ticket_code,qr_token_ciphertext,attendee_name").eq("order_id",order.id).order("created_at");
  if(savedError)throw savedError;
  const restored=[];
  for(const row of saved||[])restored.push({ticket_code:row.ticket_code,attendee_name:row.attendee_name,qr_payload:"CHUKA-TICKET:"+await decryptToken(row.qr_token_ciphertext,encryptionKey)});
  if(restored.length!==order.quantity)throw new Error("Previously issued tickets could not be recovered");
  return restored;
 }
 return tickets.map(t=>({ticket_code:t.ticket_code,qr_payload:"CHUKA-TICKET:"+t.qr_token}));
}
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return json({error:"Method not allowed"},405);
 const url=Deno.env.get("SUPABASE_URL"),service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"),secret=Deno.env.get("PAYSTACK_SECRET_KEY"),encryptionKey=Deno.env.get("EVENT_TICKET_ENCRYPTION_KEY");
 if(!url||!service||!secret||!encryptionKey||encryptionKey.length<32)return json({error:"Event payments require Supabase, Paystack and a dedicated 32-character ticket encryption key"},503);
 const db=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
 const rawBody=await req.text();
 let body:any={};try{body=JSON.parse(rawBody)}catch{return json({error:"Invalid JSON"},400)}

 // Paystack webhooks are authenticated with the raw request body HMAC.
 const signature=req.headers.get("paystack-signature")||req.headers.get("x-paystack-signature");
 if(signature){
  const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(secret),{name:"HMAC",hash:"SHA-512"},false,["sign"]);
  const expected=hex(new Uint8Array(await crypto.subtle.sign("HMAC",key,new TextEncoder().encode(rawBody))));
  if(expected!==signature)return json({error:"Invalid webhook signature"},401);
  if(typeof body.event==="string"&&body.event.startsWith("refund.")&&typeof body.data?.transaction_reference==="string"){
   const refundStatus=body.event==="refund.pending"?"pending":body.event==="refund.processing"?"processing":body.event==="refund.processed"?"processed":body.event==="refund.failed"?"failed":body.event==="refund.needs-attention"?"needs_attention":null;
   if(refundStatus){
    const {data:recovery}=await db.from("event_payment_recoveries").select("order_reference").eq("order_reference",body.data.transaction_reference).maybeSingle();
    if(recovery){
     const {error}=await db.rpc("set_event_payment_refund_status",{p_order_reference:recovery.order_reference,p_status:refundStatus,p_refund_id:body.data.id?Number(body.data.id):null,p_error:null});
     if(error)throw error;
    }
   }
   return json({received:true});
  }
  if(body.event==="charge.success"&&typeof body.data?.reference==="string"){
   const ref=body.data.reference;
   const {data:activation}=await db.from("event_activation_orders").select("*").eq("reference",ref).maybeSingle();
   if(activation){
    const tx=await paystack(secret,"/transaction/verify/"+encodeURIComponent(ref));
    if(tx.status!=="success"||tx.reference!==ref||tx.currency!=="KES"||Number(tx.amount)!==20000)return json({error:"Activation payment does not match order"},400);
    if(activation.status!=="paid"){
     const {data:completion,error}=await db.rpc("complete_event_activation_order",{p_reference:ref,p_transaction_id:Number(tx.id)});
     if(error)throw error;
     if(completion?.refund_required)await startRefund(db,ref,secret);
    }
    return json({received:true});
   }
   const {data:clubOrder}=await db.from("club_membership_orders").select("*").eq("reference",ref).maybeSingle();
   if(clubOrder){
    const tx=await paystack(secret,"/transaction/verify/"+encodeURIComponent(ref));
    if(tx.status!=="success"||tx.reference!==ref||tx.currency!=="KES"||Number(tx.amount)!==Number(clubOrder.amount_subunits))return json({error:"Club membership payment does not match order"},400);
    if(clubOrder.status!=="paid"){
     const {error}=await db.rpc("complete_club_membership_order",{p_reference:ref,p_transaction_id:Number(tx.id),p_paystack_fee_subunits:Number(tx.fees||0)});
     if(error)throw error;
    }
    return json({received:true});
   }
   const {data:order}=await db.from("event_ticket_orders").select("*").eq("reference",ref).maybeSingle();
   if(!order)return json({received:true});
   const tx=await paystack(secret,"/transaction/verify/"+encodeURIComponent(ref));
   if(tx.status!=="success"||tx.reference!==ref||tx.currency!=="KES"||Number(tx.amount)!==Number(order.total_amount_subunits))return json({error:"Transaction does not match order"},400);
   const {data:already}=await db.from("event_ticket_orders").select("status").eq("reference",ref).maybeSingle();
   if(already?.status!=="paid")await issueTickets(db,order,Number(tx.id),encryptionKey);
  }
  return json({received:true});
 }

 const action=body.action;
 if(action==="public_club_directory"){
  const clubId=String(body.club_id||"");
  if(!clubId)return json({error:"Club ID is required"},400);
  const {data:club,error:clubError}=await db.from("clubs").select("id,is_public").eq("id",clubId).maybeSingle();
  if(clubError)throw clubError;
  if(!club||!club.is_public)return json({error:"Public club not found"},404);
  const [{data:memberRows,error:memberError},{data:leaderRows,error:leaderError}]=await Promise.all([
   db.from("club_members").select("user_id,joined_at,expires_at").eq("club_id",clubId).eq("membership_status","active").eq("show_in_public_directory",true),
   db.from("club_leadership").select("user_id,position_title").eq("club_id",clubId).eq("active",true)
  ]);
  if(memberError)throw memberError;if(leaderError)throw leaderError;
  const currentMembers=(memberRows||[]).filter((m:any)=>!m.expires_at||new Date(m.expires_at)>new Date());
  const ids=[...new Set([...currentMembers.map((m:any)=>m.user_id),...(leaderRows||[]).map((l:any)=>l.user_id)])];
  const {data:profiles,error:profileError}=ids.length
   ?await db.from("profiles").select("id,display_name,photo_url").in("id",ids)
   :{data:[],error:null};
  if(profileError)throw profileError;
  const byId=new Map((profiles||[]).map((p:any)=>[p.id,p]));
  return json({
   members:currentMembers.map((m:any)=>{const p=byId.get(m.user_id);return {display_name:p?.display_name||"Club member",photo_url:p?.photo_url||null,joined_at:m.joined_at}}),
   leaders:(leaderRows||[]).map((l:any)=>{const p=byId.get(l.user_id);return {display_name:p?.display_name||"Club leader",photo_url:p?.photo_url||null,position_title:l.position_title}})
  });
 }
 const auth=await authenticate(req);
 if(action==="event_metrics"){
  if(!auth)return json({error:"Organiser sign-in required"},401);
  const eventId=String(body.event_id||"");
  if(!eventId)return json({error:"Event ID is required"},400);
  const {data:metrics,error}=await db.rpc("event_ticket_metrics",{p_event_id:eventId,p_organiser_id:auth.uid});
  if(error)return json({error:error.message||"Could not load event metrics"},403);
  return json({metrics});
 }
 if(action==="payout_status"){
  if(!auth)return json({error:"Organiser sign-in required"},401);
  const {data:payout}=await db.from("event_organiser_payouts").select("business_name,bank_name,account_last4,status").eq("organiser_id",auth.uid).maybeSingle();
  return json({connected:!!payout,payout:payout||null});
 }
 if(action==="list_banks"){
  if(!auth)return json({error:"Organiser sign-in required"},401);
  const banks=await paystack(secret,"/bank?country=kenya&currency=KES&perPage=100");
  return json({banks:(banks||[]).filter((bank:any)=>bank.active!==false).map((bank:any)=>({name:bank.name,code:String(bank.code),type:bank.type||"bank"}))});
 }
 if(action==="connect_payout"){
  if(!auth)return json({error:"Organiser sign-in required"},401);
  const businessName=typeof body.business_name==="string"?body.business_name.trim():"";
  const bankCode=typeof body.bank_code==="string"?body.bank_code.trim():"";
  const account=typeof body.account_number==="string"?body.account_number.replace(/\s/g,""):"";
  if(businessName.length<2||!/^[0-9]{1,8}$/.test(bankCode)||!/^[0-9]{8,20}$/.test(account))return json({error:"Enter a business name, supported bank and valid account number"},400);
  const {data:existing}=await db.from("event_organiser_payouts").select("paystack_subaccount_code").eq("organiser_id",auth.uid).maybeSingle();
  if(existing?.paystack_subaccount_code)return json({error:"A payout account is already connected. Contact support to change it."},409);
  const banks=await paystack(secret,"/bank?country=kenya&currency=KES&perPage=100");
  const bank=(banks||[]).find((item:any)=>String(item.code)===bankCode&&item.active!==false);
  if(!bank)return json({error:"Choose a valid active Kenyan bank from the list."},400);
  const sub=await paystack(secret,"/subaccount",{business_name:businessName,settlement_bank:bankCode,account_number:account,percentage_charge:5,primary_contact_email:auth.email||undefined});
  const {error}=await db.from("event_organiser_payouts").insert({organiser_id:auth.uid,business_name:businessName,paystack_subaccount_code:sub.subaccount_code,bank_name:sub.settlement_bank||bank.name,account_last4:account.slice(-4),status:"active"});
  if(error)return json({error:"Paystack created the settlement account but Chuka could not save its reference. Contact support before retrying."},500);
  return json({success:true,bank_name:sub.settlement_bank||bank.name,account_last4:account.slice(-4),split:"95% organiser / 5% Chuka Comrades"});
 }
  if(action==="managed_clubs"){
   if(!auth)return json({error:"Sign in to manage clubs"},401);
   const {data:owned,error:ownedError}=await db.from("clubs").select("id,name,slug,category,membership_fee_kes,membership_fee_period").eq("owner_user_id",auth.uid);
   if(ownedError)throw ownedError;
   const {data:leadership,error:leadError}=await db.from("club_leadership").select("club_id,permissions").eq("user_id",auth.uid).eq("active",true);
   if(leadError)throw leadError;
   const ids=[...new Set([...(owned||[]).map((c:any)=>c.id),...(leadership||[]).filter((l:any)=>Object.values(l.permissions||{}).some((v:any)=>v===true)).map((l:any)=>l.club_id)])];
   if(!ids.length)return json({clubs:[]});
   const {data:clubs,error}=await db.from("clubs").select("id,name,slug,category,membership_fee_kes,membership_fee_period,owner_user_id").in("id",ids);
   if(error)throw error;
   const {data:payouts}=await db.from("club_payout_accounts").select("club_id,business_name,bank_name,account_last4,status").in("club_id",ids);
   return json({clubs:(clubs||[]).map((c:any)=>({...c,payout:(payouts||[]).find((p:any)=>p.club_id===c.id)||null,owner:c.owner_user_id===auth.uid,permissions:(leadership||[]).find((l:any)=>l.club_id===c.id)?.permissions||{}}))});
  }
  if(action==="club_portal"){
   if(!auth)return json({error:"Sign in to manage this club"},401);
   const clubId=String(body.club_id||"");
   if(!clubId)return json({error:"Club ID is required"},400);
   const {data:club,error:clubError}=await db.from("clubs").select("*").eq("id",clubId).maybeSingle();
   if(clubError)throw clubError;
   if(!club)return json({error:"Club not found"},404);
   const {data:leaders,error:leadersError}=await db.from("club_leadership").select("id,user_id,position_title,permissions,active,term_start,term_end,created_at").eq("club_id",clubId).order("created_at");
   if(leadersError)throw leadersError;
   const own=club.owner_user_id===auth.uid;
   const myLead=(leaders||[]).find((l:any)=>l.user_id===auth.uid&&l.active);
   if(!own&&!myLead)return json({error:"You are not authorised to access this club portal"},403);
   const permissions=myLead?.permissions||{};
   const canManageMembers=own||permissions.manage_members===true;
   const canManageLeadership=own||permissions.manage_leadership===true;
   const canManageClub=own||permissions.manage_club===true;
   const {data:members,error:membersError}=canManageMembers
    ?await db.from("club_members").select("id,user_id,membership_status,show_in_public_directory,joined_at,expires_at").eq("club_id",clubId).order("joined_at",{ascending:false}).limit(500)
    :{data:[],error:null};
   if(membersError)throw membersError;
   const {data:payout}=await db.from("club_payout_accounts").select("business_name,bank_name,account_last4,status").eq("club_id",clubId).maybeSingle();
   const visibleMembers=(members||[]).map((m:any)=>({...m,membership_status:m.membership_status==="active"&&m.expires_at&&new Date(m.expires_at)<new Date()?"expired":m.membership_status}));
   return json({club,leaders:leaders||[],members:visibleMembers,permissions:{manage_club:canManageClub,manage_members:canManageMembers,manage_leadership:canManageLeadership,manage_finance:own||permissions.manage_finance===true},is_owner:own,payout:payout||null});
  }
  if(action==="club_update_profile"){
   if(!auth)return json({error:"Sign in to edit this club"},401);
   const clubId=String(body.club_id||"");
   const name=String(body.name||"").trim(),category=String(body.category||"").trim();
   const description=String(body.description||"").trim(),objectives=String(body.objectives||"").trim();
   const contactEmail=String(body.contact_email||"").trim(),contactPhone=String(body.contact_phone||"").trim();
   const meetingSchedule=String(body.meeting_schedule||"").trim();
   const membershipFee=Number(body.membership_fee_kes);
   const membershipPeriod=String(body.membership_fee_period||"one_time");
   if(!clubId||name.length<3||name.length>120||category.length<2||category.length>60||description.length>2000||objectives.length>2000||contactEmail.length>254||contactPhone.length>40||meetingSchedule.length>250||!Number.isFinite(membershipFee)||membershipFee<0||membershipFee>1000000||!["one_time","semester","academic_year"].includes(membershipPeriod))
    return json({error:"Check the club profile and membership fee details"},400);
   if(contactEmail&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail))return json({error:"Enter a valid contact email"},400);
   const {data:club}=await db.from("clubs").select("id,owner_user_id").eq("id",clubId).maybeSingle();
   if(!club)return json({error:"Club not found"},404);
   const {data:actorLead}=await db.from("club_leadership").select("permissions").eq("club_id",clubId).eq("user_id",auth.uid).eq("active",true).maybeSingle();
   if(club.owner_user_id!==auth.uid&&actorLead?.permissions?.manage_club!==true)return json({error:"You do not have permission to edit this club profile"},403);
   const {error}=await db.from("clubs").update({name,category,description,objectives,contact_email:contactEmail||null,contact_phone:contactPhone||null,meeting_schedule:meetingSchedule||null,membership_fee_kes:membershipFee,membership_fee_period:membershipPeriod,updated_at:new Date().toISOString()}).eq("id",clubId);
   if(error)throw error;
   return json({success:true});
  }
  if(action==="club_save_leader"){
   if(!auth)return json({error:"Sign in to manage club leadership"},401);
   const clubId=String(body.club_id||""),memberLookup=String(body.user_id||"").trim(),position=String(body.position_title||"").trim();
   if(!clubId||memberLookup.length<5||position.length<2||position.length>80)return json({error:"Enter a member email or Firebase UID and committee position"},400);
   let targetUid=memberLookup;
   if(memberLookup.includes("@")){
    const {data:profile,error:profileError}=await db.from("profiles").select("id").eq("email",memberLookup.toLowerCase()).maybeSingle();
    if(profileError)throw profileError;
    if(!profile)return json({error:"No Chuka Comrades account was found for that email. Ask the member to sign in first."},404);
    targetUid=profile.id;
   }
   if(targetUid.length<10)return json({error:"The member account could not be resolved"},400);
   const {data:club}=await db.from("clubs").select("id,owner_user_id").eq("id",clubId).maybeSingle();
   if(!club)return json({error:"Club not found"},404);
   const {data:actorLead}=await db.from("club_leadership").select("permissions").eq("club_id",clubId).eq("user_id",auth.uid).eq("active",true).maybeSingle();
   if(club.owner_user_id!==auth.uid&&actorLead?.permissions?.manage_leadership!==true)return json({error:"You do not have permission to manage leadership"},403);
   const rawPermissions=body.permissions&&typeof body.permissions==="object"?body.permissions:{};
   const permissions={manage_club:rawPermissions.manage_club===true,manage_members:rawPermissions.manage_members===true,manage_finance:rawPermissions.manage_finance===true,manage_leadership:rawPermissions.manage_leadership===true,manage_events:rawPermissions.manage_events===true};
   const {data:existing}=await db.from("club_leadership").select("id").eq("club_id",clubId).eq("user_id",targetUid).eq("active",true).maybeSingle();
   let result;
   if(existing)result=await db.from("club_leadership").update({position_title:position,permissions,appointed_by:auth.uid,active:true}).eq("id",existing.id).select("id").single();
   else result=await db.from("club_leadership").insert({club_id:clubId,user_id:targetUid,position_title:position,permissions,appointed_by:auth.uid,active:true}).select("id").single();
   if(result.error)throw result.error;
   return json({success:true,leader_id:result.data.id});
  }
  if(action==="club_pause_leader"){
   if(!auth)return json({error:"Sign in to manage club leadership"},401);
   const clubId=String(body.club_id||""),leaderId=String(body.leader_id||"");
   const {data:club}=await db.from("clubs").select("id,owner_user_id").eq("id",clubId).maybeSingle();
   if(!club)return json({error:"Club not found"},404);
   const {data:actorLead}=await db.from("club_leadership").select("permissions").eq("club_id",clubId).eq("user_id",auth.uid).eq("active",true).maybeSingle();
   if(club.owner_user_id!==auth.uid&&actorLead?.permissions?.manage_leadership!==true)return json({error:"You do not have permission to manage leadership"},403);
   const {data:target}=await db.from("club_leadership").select("user_id").eq("id",leaderId).eq("club_id",clubId).maybeSingle();
   if(!target)return json({error:"Committee member not found"},404);
   if(target.user_id===club.owner_user_id)return json({error:"The club owner cannot be removed from leadership"},409);
   const {error}=await db.from("club_leadership").update({active:false}).eq("id",leaderId).eq("club_id",clubId);
   if(error)throw error;
   return json({success:true});
  }
  if(action==="club_update_member_status"){
   if(!auth)return json({error:"Sign in to manage club members"},401);
   const clubId=String(body.club_id||""),memberId=String(body.member_id||""),status=String(body.status||"");
   if(!["active","suspended","left"].includes(status))return json({error:"Invalid membership status"},400);
   const {data:club}=await db.from("clubs").select("id,owner_user_id").eq("id",clubId).maybeSingle();
   if(!club)return json({error:"Club not found"},404);
   const {data:actorLead}=await db.from("club_leadership").select("permissions").eq("club_id",clubId).eq("user_id",auth.uid).eq("active",true).maybeSingle();
   if(club.owner_user_id!==auth.uid&&actorLead?.permissions?.manage_members!==true)return json({error:"You do not have permission to manage members"},403);
   const {data:member}=await db.from("club_members").select("id,membership_status,expires_at").eq("id",memberId).eq("club_id",clubId).maybeSingle();
   if(!member)return json({error:"Club member not found"},404);
   if(status==="active"&&member.expires_at&&new Date(member.expires_at)<new Date())return json({error:"This membership has expired. The member must renew before being reactivated."},409);
   const {error}=await db.from("club_members").update({membership_status:status}).eq("id",memberId).eq("club_id",clubId);
   if(error)throw error;
   return json({success:true,status});
  }
  if(action==="connect_club_payout"){
   if(!auth)return json({error:"Sign in with a club finance account"},401);
   const clubId=String(body.club_id||""),businessName=typeof body.business_name==="string"?body.business_name.trim():"",bankCode=typeof body.bank_code==="string"?body.bank_code.trim():"",account=typeof body.account_number==="string"?body.account_number.replace(/\s/g,""):"";
   if(!clubId||businessName.length<2||!/^[0-9]{1,8}$/.test(bankCode)||!/^[0-9]{8,20}$/.test(account))return json({error:"Enter the club/business name, supported bank and valid account number"},400);
   const {data:club}=await db.from("clubs").select("id,name,owner_user_id").eq("id",clubId).maybeSingle();
   if(!club)return json({error:"Club not found"},404);
   const {data:lead}=await db.from("club_leadership").select("permissions").eq("club_id",clubId).eq("user_id",auth.uid).eq("active",true).maybeSingle();
   if(club.owner_user_id!==auth.uid&&lead?.permissions?.manage_finance!==true)return json({error:"You do not have permission to manage this club's finances"},403);
   const {data:existing}=await db.from("club_payout_accounts").select("paystack_subaccount_code").eq("club_id",clubId).maybeSingle();
   if(existing?.paystack_subaccount_code)return json({error:"A payout account is already connected for this club. Contact support to change it."},409);
   const banks=await paystack(secret,"/bank?country=kenya&currency=KES&perPage=100");
   const bank=(banks||[]).find((item:any)=>String(item.code)===bankCode&&item.active!==false);
   if(!bank)return json({error:"Choose a valid active Kenyan bank from the list."},400);
   const sub=await paystack(secret,"/subaccount",{business_name:businessName,settlement_bank:bankCode,account_number:account,percentage_charge:0,primary_contact_email:auth.email||undefined});
   const {error}=await db.from("club_payout_accounts").insert({club_id:clubId,business_name:businessName,paystack_subaccount_code:sub.subaccount_code,bank_name:sub.settlement_bank||bank.name,account_last4:account.slice(-4),status:"active"});
   if(error)return json({error:"Paystack created the settlement account but Chuka could not save its reference. Contact support before retrying."},500);
   return json({success:true,bank_name:sub.settlement_bank||bank.name,account_last4:account.slice(-4),platform_commission_percent:0,fee_bearer:"club"});
  }
  if(action==="initialize_club_membership"){
   if(!auth)return json({error:"Sign in before joining a paid club"},401);
   if(!auth.email||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(auth.email))return json({error:"Your account needs a valid email address for Paystack checkout"},400);
   const clubId=String(body.club_id||"");
   if(!clubId)return json({error:"Club ID is required"},400);
   const {data:club}=await db.from("clubs").select("id,name,membership_fee_kes,membership_fee_period,is_public").eq("id",clubId).eq("is_public",true).maybeSingle();
   if(!club||Number(club.membership_fee_kes)<=0)return json({error:"This club is not accepting paid membership"},404);
   const {data:payout}=await db.from("club_payout_accounts").select("paystack_subaccount_code,status").eq("club_id",clubId).maybeSingle();
   if(!payout||payout.status!=="active")return json({error:"This club has not connected its Paystack settlement account yet"},409);
   const ref="clm-"+crypto.randomUUID().replaceAll("-","");
   const {data:order,error}=await db.rpc("create_club_membership_order",{p_reference:ref,p_club_id:clubId,p_user_id:auth.uid,p_buyer_email:auth.email});
   if(error)return json({error:error.message||"Could not create membership order"},400);
   if(order.status==="paid")return json({success:true,already_completed:true});
   if(order.authorization_url)return json({success:true,reference:order.reference,authorization_url:order.authorization_url,amount_kes:Number(order.amount_subunits)/100});
   let checkout:any;
   try{
    checkout=await paystack(secret,"/transaction/initialize",{email:auth.email,amount:Number(order.amount_subunits),currency:"KES",reference:order.reference,subaccount:payout.paystack_subaccount_code,bearer:"subaccount",callback_url:"https://bluetmobcompany-glitch.github.io/Chuka-Comrades-App/?club_membership_reference="+encodeURIComponent(order.reference)+"#/clubs",metadata:{purpose:"chuka_club_membership",club_id:clubId,club_name:club.name,order_id:order.id,membership_period:club.membership_fee_period}});
   }catch(error){return json({error:error instanceof Error?error.message:"Paystack membership checkout failed"},502);}
   const {error:saveError}=await db.from("club_membership_orders").update({authorization_url:checkout.authorization_url}).eq("reference",order.reference);
   if(saveError)return json({error:"Paystack checkout started but its link could not be saved. Contact support before retrying."},500);
   return json({success:true,reference:order.reference,authorization_url:checkout.authorization_url,amount_kes:Number(order.amount_subunits)/100});
  }
  if(action==="verify_club_membership"){
   if(!auth)return json({error:"Sign in to verify your club membership"},401);
   const ref=typeof body.reference==="string"?body.reference.trim():"";
   if(!/^clm-[a-f0-9]{32}$/.test(ref))return json({error:"Invalid membership reference"},400);
   const {data:order}=await db.from("club_membership_orders").select("id,club_id,user_id,status,amount_subunits,expires_at").eq("reference",ref).eq("user_id",auth.uid).maybeSingle();
   if(!order)return json({error:"Membership order not found"},404);
   if(order.status==="paid")return json({success:true,active:true,club_id:order.club_id});
   if(order.status!=="pending")return json({error:"This membership checkout is no longer payable"},409);
   const tx=await paystack(secret,"/transaction/verify/"+encodeURIComponent(ref));
   if(tx.status!=="success"||tx.reference!==ref||tx.currency!=="KES"||Number(tx.amount)!==Number(order.amount_subunits))return json({error:"Club membership payment is not confirmed"},402);
   const {error}=await db.rpc("complete_club_membership_order",{p_reference:ref,p_transaction_id:Number(tx.id),p_paystack_fee_subunits:Number(tx.fees||0)});
   if(error)return json({error:error.message||"Payment confirmed but membership activation is pending. Contact support."},409);
   return json({success:true,active:true,club_id:order.club_id});
  }
  if(action==="initialize_activation"){
  if(!auth)return json({error:"Organiser sign-in required"},401);
  if(!auth.email||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(auth.email))return json({error:"Your signed-in account needs a valid email address for Paystack checkout"},400);
  const eventId=String(body.event_id||"");
  if(!eventId)return json({error:"Event ID is required"},400);
  const {data:event}=await db.from("events").select("id,title,organiser_id,status,entry_mode").eq("id",eventId).maybeSingle();
  if(!event||event.organiser_id!==auth.uid||event.entry_mode!=="free"||event.status!=="activation_pending")return json({error:"This event is not awaiting activation payment"},404);
  const ref="act-"+crypto.randomUUID().replaceAll("-","");
  const {data:order,error}=await db.rpc("create_event_activation_order",{p_reference:ref,p_event_id:eventId,p_organiser_id:auth.uid});
  if(error)return json({error:error.message||"Could not create activation payment"},400);
  if(order.status==="paid")return json({success:true,already_completed:true,event_id:eventId});
  if(order.authorization_url)return json({success:true,reference:order.reference,authorization_url:order.authorization_url,amount_kes:200});
  let checkout:any;
  try{
   checkout=await paystack(secret,"/transaction/initialize",{email:auth.email,amount:20000,currency:"KES",reference:order.reference,callback_url:"https://bluetmobcompany-glitch.github.io/Chuka-Comrades-App/?activation_reference="+encodeURIComponent(order.reference)+"#/events",metadata:{purpose:"chuka_event_activation",event_id:eventId,order_id:order.id}});
  }catch(error){return json({error:error instanceof Error?error.message:"Paystack activation checkout failed"},502);}
  const {error:saveError}=await db.from("event_activation_orders").update({authorization_url:checkout.authorization_url}).eq("reference",order.reference);
  if(saveError)return json({error:"Paystack checkout started but its link could not be saved. Contact support before retrying."},500);
  return json({success:true,reference:order.reference,authorization_url:checkout.authorization_url,amount_kes:200});
 }
 if(action==="verify_activation"){
  if(!auth)return json({error:"Organiser sign-in required"},401);
  const ref=typeof body.reference==="string"?body.reference.trim():"";
  if(!/^act-[a-f0-9]{32}$/.test(ref))return json({error:"Invalid activation reference"},400);
  const {data:order}=await db.from("event_activation_orders").select("id,event_id,organiser_id,status,expires_at").eq("reference",ref).eq("organiser_id",auth.uid).maybeSingle();
  if(!order)return json({error:"Activation order not found"},404);
  if(order.status==="paid")return json({success:true,activated:true,event_id:order.event_id});
  if(["refund_required","refund_pending","refunded","refund_failed"].includes(order.status)){
   const refundStatus=await startRefund(db,ref,secret);
   return json({success:false,refund_required:true,refund_status:refundStatus,message:"This activation payment is in the refund process."},200);
  }
  if(!["pending","expired"].includes(order.status))return json({error:"This activation payment cannot be completed"},409);
  const tx=await paystack(secret,"/transaction/verify/"+encodeURIComponent(ref));
  if(tx.status!=="success"||tx.reference!==ref||tx.currency!=="KES"||Number(tx.amount)!==20000)return json({error:"KSh 200 activation payment is not confirmed"},402);
  const {data:completion,error}=await db.rpc("complete_event_activation_order",{p_reference:ref,p_transaction_id:Number(tx.id)});
  if(error)return json({error:error.message||"Payment confirmed but event activation is pending. Contact support."},409);
  if(completion?.refund_required){
   const refundStatus=await startRefund(db,ref,secret);
   return json({success:false,refund_required:true,refund_status:refundStatus,message:"The event could not be activated from this payment. A refund has been initiated or queued."},200);
  }
  return json({success:true,activated:true,event_id:order.event_id});
 }
 if(action==="initialize"){
  const eventId=String(body.event_id||""),typeId=String(body.ticket_type_id||"");
  const qty=Number(body.quantity),name=String(body.attendee_name||"").trim(),email=String(body.attendee_email||"").trim().toLowerCase(),phone=String(body.attendee_phone||"").trim();
  if(!eventId||!typeId||!Number.isInteger(qty)||qty<1||qty>10||name.length<2||phone.replace(/\D/g,"").length<9||phone.replace(/\D/g,"").length>15||!/^\S+@\S+\.\S+$/.test(email))return json({error:"Enter your name, valid email, phone number, ticket type and quantity (up to 10)"},400);
  const {data:event}=await db.from("events").select("id,title,organiser_id,status,entry_mode").eq("id",eventId).maybeSingle();
  if(!event||event.status!=="published"||event.entry_mode!=="paid")return json({error:"This event is not accepting paid ticket orders"},404);
  const {data:payout}=await db.from("event_organiser_payouts").select("paystack_subaccount_code,status").eq("organiser_id",event.organiser_id).maybeSingle();
  if(!payout||payout.status!=="active")return json({error:"The organiser has not connected a Paystack settlement account yet"},409);
  const ref="evt-"+crypto.randomUUID().replaceAll("-","");
  const {data:order,error}=await db.rpc("create_event_ticket_order",{p_reference:ref,p_event_id:eventId,p_ticket_type_id:typeId,p_buyer_user_id:auth?.uid??null,p_attendee_name:name,p_attendee_email:email,p_attendee_phone:phone||null,p_quantity:qty});
  if(error)return json({error:error.message||"Could not reserve tickets"},400);
  let checkout:any;
  try{
   checkout=await paystack(secret,"/transaction/initialize",{email,amount:Number(order.total_amount_subunits),currency:"KES",reference:ref,subaccount:payout.paystack_subaccount_code,bearer:"subaccount",callback_url:"https://bluetmobcompany-glitch.github.io/Chuka-Comrades-App/?event_payment=1#/events",metadata:{purpose:"chuka_event_ticket",event_id:eventId,order_id:order.id,ticket_quantity:qty}});
  }catch(error){
   await db.from("event_ticket_orders").update({status:"failed"}).eq("reference",ref);
   return json({error:error instanceof Error?error.message:"Paystack checkout failed"},502);
  }
  return json({success:true,reference:ref,authorization_url:checkout.authorization_url,amount_kes:Number(order.total_amount_subunits)/100,commission_kes:Number(order.platform_commission_subunits)/100,quantity:qty});
 }
 if(action==="my_tickets"){
  const ref=typeof body.reference==="string"?body.reference.trim():"";
  const email=String(body.attendee_email||"").trim().toLowerCase();
  if(!/^evt-[a-f0-9]{32}$/.test(ref)||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return json({error:"Enter the order reference and purchase email"},400);
  const {data:order}=await db.from("event_ticket_orders").select("id,status,event_id").eq("reference",ref).eq("attendee_email",email).maybeSingle();
  if(!order||order.status!=="paid")return json({error:"Paid ticket order not found"},404);
  const {data:rows,error}=await db.from("event_tickets").select("ticket_code,qr_token_ciphertext,attendee_name").eq("order_id",order.id).order("created_at");
  if(error)return json({error:"Could not load your tickets"},500);
  const tickets=[];
  for(const row of rows||[]){try{tickets.push({ticket_code:row.ticket_code,attendee_name:row.attendee_name,qr_payload:"CHUKA-TICKET:"+await decryptToken(row.qr_token_ciphertext,encryptionKey)})}catch{return json({error:"Ticket security key changed. Contact support."},500)}}
  return json({success:true,tickets});
 }
 if(action==="verify"){
  const ref=typeof body.reference==="string"?body.reference.trim():"";
  const email=String(body.attendee_email||"").trim().toLowerCase();
  if(!/^evt-[a-f0-9]{32}$/.test(ref)||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return json({error:"Enter the order reference and purchase email"},400);
  const {data:order}=await db.from("event_ticket_orders").select("*").eq("reference",ref).eq("attendee_email",email).maybeSingle();
  if(!order)return json({error:"Ticket order not found"},404);
  if(order.status==="paid")return json({success:true,already_completed:true,reference:ref});
  if(["refund_required","refund_pending","refunded","refund_failed"].includes(order.status)){
   const {data:recovery}=await db.from("event_payment_recoveries").select("status").eq("order_reference",ref).maybeSingle();
   const refundStatus=order.status==="refund_required"?await startRefund(db,ref,secret):(recovery?.status||"failed");
   return json({success:false,refund_required:true,refund_status:refundStatus,message:"This ticket payment is in the refund process."},200);
  }
  if(!["pending","expired"].includes(order.status))return json({error:"This ticket payment cannot be completed"},409);
  const tx=await paystack(secret,"/transaction/verify/"+encodeURIComponent(ref));
  if(tx.status!=="success"||tx.reference!==ref||tx.currency!=="KES"||Number(tx.amount)!==Number(order.total_amount_subunits))return json({error:"Payment is not confirmed or does not match the order"},402);
  const issued=await issueTickets(db,order,Number(tx.id),secret);
  if(!Array.isArray(issued))return json({success:false,refund_required:true,refund_status:issued.refund_status,message:"Payment succeeded but the remaining ticket inventory was no longer available. Your refund is being processed."},200);
  return json({success:true,reference:ref,tickets:issued});
 }
 return json({error:"Unsupported event payment action"},400);
});
