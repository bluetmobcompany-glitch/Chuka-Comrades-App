import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { createRemoteJWKSet, jwtVerify } from "npm:jose@5.9.6";
const FIREBASE_PROJECT_ID = "chuka-comrades-app";
const FIREBASE_JWKS = createRemoteJWKSet(new URL("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com"));
const corsHeaders = {"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
const json=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{...corsHeaders,"Content-Type":"application/json; charset=utf-8"}});
async function verifyPaystack(reference:string,secret:string){const response=await fetch(`https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`,{headers:{Authorization:`Bearer ${secret}`},signal:AbortSignal.timeout(20000)});const result=await response.json().catch(()=>null);if(!response.ok||!result?.status||!result?.data)throw new Error(result?.message||"Could not verify Paystack payment");return result.data;}
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:corsHeaders});
 if(req.method!=="POST")return json({error:"Method not allowed"},405);
 const authHeader=req.headers.get("Authorization")||"";const token=authHeader.toLowerCase().startsWith("bearer ")?authHeader.slice(7).trim():"";
 if(!token)return json({error:"Sign in to Chuka Comrades first."},401);
 let claims:Record<string,unknown>;
 try{const verified=await jwtVerify(token,FIREBASE_JWKS,{issuer:`https://securetoken.google.com/${FIREBASE_PROJECT_ID}`,audience:FIREBASE_PROJECT_ID,algorithms:["RS256"],clockTolerance:5});claims=verified.payload as Record<string,unknown>;if(typeof claims.sub!=="string"||!claims.sub)return json({error:"Your session is not authorised. Sign in again."},401);}catch{return json({error:"Your session is invalid or expired. Sign in again."},401);}
 const userId=claims.sub as string;const email=typeof claims.email==="string"?claims.email.trim().toLowerCase():"";
 if(!email)return json({error:"Your Google account must provide an email address for Paystack."},400);
 const url=Deno.env.get("SUPABASE_URL"),serviceRoleKey=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"),secret=Deno.env.get("PAYSTACK_SECRET_KEY");
 if(!url||!serviceRoleKey||!secret)return json({error:"Hostel subscription payment service is not configured."},503);
 const admin=createClient(url,serviceRoleKey,{auth:{persistSession:false,autoRefreshToken:false}});
 let body:any;try{body=await req.json();}catch{return json({error:"Request body must be valid JSON."},400);}
 if(body?.action==="initialize"){
  const {data:semester,error:semesterError}=await admin.from("hostel_semesters").select("id,semester_name,starts_on,ends_on,amount_kes").eq("is_active",true).maybeSingle();
  if(semesterError||!semester)return json({error:"The Accommodation Manager has not activated the current semester yet."},409);
  const {data:existingPaid}=await admin.from("hostel_student_subscriptions").select("id").eq("student_user_id",userId).eq("semester_id",semester.id).eq("status","paid").limit(1).maybeSingle();
  if(existingPaid)return json({success:true,already_paid:true,semester:semester.semester_name});
  const {data:pendingPayment}=await admin.from("hostel_student_subscriptions").select("reference,authorization_url").eq("student_user_id",userId).eq("semester_id",semester.id).eq("status","pending").order("created_at",{ascending:false}).limit(1).maybeSingle();
  if(pendingPayment?.authorization_url)return json({success:true,reference:pendingPayment.reference,amount_kes:semester.amount_kes,semester:semester.semester_name,authorization_url:pendingPayment.authorization_url,reused_pending:true});
  if(pendingPayment)await admin.from("hostel_student_subscriptions").update({status:"failed",updated_at:new Date().toISOString()}).eq("reference",pendingPayment.reference).eq("status","pending");
  const reference=`hostel-sub-${crypto.randomUUID().replaceAll("-","")}`;const amountSubunits=Number(semester.amount_kes)*100;
  const {error:insertError}=await admin.from("hostel_student_subscriptions").insert({student_user_id:userId,semester_id:semester.id,reference,amount_subunits:amountSubunits,currency:"KES",status:"pending"});
  if(insertError)return json({error:"Could not create your subscription payment record."},500);
  const origin=req.headers.get("origin")||"https://bluetmobcompany-glitch.github.io";let callbackUrl:string;
  try{const parsed=new URL(origin);const allowed=parsed.hostname==="bluetmobcompany-glitch.github.io"||parsed.hostname==="localhost"||parsed.hostname==="127.0.0.1";if(!allowed)throw new Error("Untrusted app origin");const basePath=parsed.hostname==="bluetmobcompany-glitch.github.io"?"/Chuka-Comrades-App/":"/";callbackUrl=`${parsed.origin}${basePath}?hostel_subscription=1#/hostel`;}catch{await admin.from("hostel_student_subscriptions").update({status:"failed"}).eq("reference",reference);return json({error:"Unable to create a trusted Paystack return URL."},400);}
  try{const response=await fetch("https://api.paystack.co/transaction/initialize",{method:"POST",headers:{Authorization:`Bearer ${secret}`,"Content-Type":"application/json"},body:JSON.stringify({email,amount:amountSubunits,currency:"KES",reference,callback_url:callbackUrl,metadata:{purpose:"chuka_hostel_student_semester_subscription",semester_id:semester.id,student_user_id:userId}}),signal:AbortSignal.timeout(20000)});const result=await response.json().catch(()=>null);if(!response.ok||!result?.status||!result?.data?.authorization_url){await admin.from("hostel_student_subscriptions").update({status:"failed"}).eq("reference",reference);return json({error:result?.message||"Paystack could not start checkout. Please retry."},502);}const {error:updateError}=await admin.from("hostel_student_subscriptions").update({authorization_url:result.data.authorization_url,access_code:result.data.access_code||null}).eq("reference",reference);if(updateError)return json({error:"Checkout started but the payment record could not be updated. Please retry."},500);return json({success:true,reference,amount_kes:semester.amount_kes,semester:semester.semester_name,authorization_url:result.data.authorization_url});}catch{await admin.from("hostel_student_subscriptions").update({status:"failed"}).eq("reference",reference);return json({error:"Paystack took too long to respond. Please retry."},504);}
 }
 if(body?.action==="verify"){
  const reference=typeof body.reference==="string"?body.reference.trim():"";if(!/^hostel-sub-[A-Za-z0-9-]{12,80}$/.test(reference))return json({error:"Invalid subscription payment reference."},400);
  const {data:payment,error}=await admin.from("hostel_student_subscriptions").select("id,reference,student_user_id,semester_id,amount_subunits,currency,status").eq("reference",reference).eq("student_user_id",userId).maybeSingle();
  if(error||!payment)return json({error:"Subscription payment not found for this account."},404);
  if(payment.status==="paid")return json({success:true,already_completed:true});
  if(payment.status!=="pending")return json({error:"This subscription payment is no longer pending."},409);
  try{const transaction=await verifyPaystack(reference,secret);if(transaction.status!=="success"||transaction.reference!==reference||transaction.currency!==payment.currency||Number(transaction.amount)!==Number(payment.amount_subunits))return json({error:"Paystack payment does not match the expected KSh 300 subscription."},402);
   const {data:updated,error:updateError}=await admin.from("hostel_student_subscriptions").update({status:"paid",paid_at:new Date().toISOString(),updated_at:new Date().toISOString()}).eq("id",payment.id).eq("status","pending").select("id").maybeSingle();
   if(updateError)return json({error:"Payment verified but subscription activation needs a retry. Contact support with your reference."},500);
   if(!updated){const {data:latest}=await admin.from("hostel_student_subscriptions").select("status").eq("id",payment.id).maybeSingle();if(latest?.status!=="paid")return json({error:"Could not activate the verified subscription. Contact support with your reference."},500);}
   return json({success:true,activated:true});
  }catch(error){return json({error:error instanceof Error?error.message:"Payment is not confirmed yet."},402);}
 }
 return json({error:"Unsupported hostel subscription action."},400);
});
