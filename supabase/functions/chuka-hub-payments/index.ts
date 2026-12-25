import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { createRemoteJWKSet, jwtVerify } from "npm:jose@5.9.6";
const PROJECT="chuka-comrades-app";
const JWKS=createRemoteJWKSet(new URL("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com"));
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
const json=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{...cors,"Content-Type":"application/json"}});
Deno.serve(async req=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return json({error:"Method not allowed"},405);
 const token=req.headers.get("Authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
 if(!token)return json({error:"Sign in first"},401);
 let uid:string;
 try{const v=await jwtVerify(token,JWKS,{issuer:`https://securetoken.google.com/${PROJECT}`,audience:PROJECT,algorithms:["RS256"],clockTolerance:5});if(typeof v.payload.sub!=="string"||v.payload.role!=="authenticated")throw new Error();uid=v.payload.sub;}catch{return json({error:"Session invalid. Sign in again."},401);}
 const url=Deno.env.get("SUPABASE_URL"),key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"),secret=Deno.env.get("PAYSTACK_SECRET_KEY");
 if(!url||!key||!secret)return json({error:"Hub payment service is not configured"},503);
 const db=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
 let body:any;try{body=await req.json()}catch{return json({error:"Invalid JSON"},400)}
 const now=new Date();
 if(body.action==="start_trial"){
  const {data:existing,error}=await db.from("chuka_hub_subscriptions").select("*").eq("user_id",uid).maybeSingle();
  if(error)return json({error:"Could not check Hub access"},500);
  if(!existing){
   const started=now.toISOString(),ends=new Date(now.getTime()+7*86400000).toISOString();
   const {error:insertError}=await db.from("chuka_hub_subscriptions").insert({user_id:uid,trial_started_at:started,trial_ends_at:ends});
   if(insertError)return json({error:"Could not start your free trial"},500);
   return json({success:true,access:true,trial:true,ends_at:ends});
  }
  const until=existing.paid_until&&new Date(existing.paid_until)>now?existing.paid_until:existing.trial_ends_at;
  return json({success:true,access:Boolean(until&&new Date(until)>now),trial:Boolean(existing.trial_ends_at&&new Date(existing.trial_ends_at)>now),ends_at:until,paid_until:existing.paid_until});
 }
 if(body.action==="initialize"){
  const {data:profile}=await db.from("profiles").select("email").eq("id",uid).maybeSingle();
  const email=profile?.email||"";
  if(!email)return json({error:"Add an email address to your student profile before paying"},400);
  const reference=`chuka-hub-${crypto.randomUUID().replaceAll("-","")}`;
  const {error:insertError}=await db.from("chuka_hub_payments").insert({user_id:uid,reference,status:"pending"});
  if(insertError)return json({error:"Could not create payment record"},500);
  const origin=req.headers.get("origin")||"https://bluetmobcompany-glitch.github.io";
  const callback=`${origin}/Chuka-Comrades-App/#/dashboard`;
  const response=await fetch("https://api.paystack.co/transaction/initialize",{method:"POST",headers:{Authorization:`Bearer ${secret}`,"Content-Type":"application/json"},body:JSON.stringify({email,amount:10000,currency:"KES",reference,callback_url:callback,metadata:{purpose:"chuka_hub_semester_subscription",user_id:uid}})});
  const result=await response.json().catch(()=>null);
  if(!response.ok||!result?.status||!result?.data?.authorization_url){await db.from("chuka_hub_payments").update({status:"failed"}).eq("reference",reference);return json({error:result?.message||"Paystack checkout could not start"},502);}
  await db.from("chuka_hub_payments").update({authorization_url:result.data.authorization_url,access_code:result.data.access_code||null}).eq("reference",reference);
  return json({success:true,reference,authorization_url:result.data.authorization_url});
 }
 if(body.action==="verify"){
  const reference=typeof body.reference==="string"?body.reference.trim():"";
  const {data:payment}=await db.from("chuka_hub_payments").select("*").eq("reference",reference).eq("user_id",uid).maybeSingle();
  if(!payment)return json({error:"Hub payment not found"},404);
  if(payment.status==="paid")return json({success:true,access:true,paid_until:payment.paid_until});
  const response=await fetch(`https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`,{headers:{Authorization:`Bearer ${secret}`}});
  const result=await response.json().catch(()=>null),tx=result?.data;
  if(!response.ok||!result?.status||tx?.status!=="success"||tx?.reference!==reference||tx?.currency!=="KES"||Number(tx?.amount)!==10000)return json({error:"Payment is not confirmed yet"},402);
  const until=new Date(Date.now()+120*86400000).toISOString();
  const {error:updateError}=await db.from("chuka_hub_payments").update({status:"paid",paid_at:now.toISOString(),paid_until:until}).eq("reference",reference);
  if(updateError)return json({error:"Payment verified but activation needs retry"},500);
  const {error:subError}=await db.from("chuka_hub_subscriptions").upsert({user_id:uid,paid_until:until,current_reference:reference,updated_at:now.toISOString()},{onConflict:"user_id"});
  if(subError)return json({error:"Payment verified but activation needs retry"},500);
  return json({success:true,access:true,paid_until:until});
 }
 return json({error:"Unsupported action"},400);
});