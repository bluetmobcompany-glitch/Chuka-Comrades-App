import { supabase } from './supabase'
import type { StudentClassProfile } from './profile'

export type ClassUnit = { id:string; unit_code:string; unit_name:string; lecturer_email:string; invitation_status:'pending'|'accepted'; created_at:string }
export type ClassResource = { id:string; unit_id:string|null; unit_code:string|null; title:string; category:string; original_name:string; storage_path:string; uploader_id:string; status:'pending'|'approved'|'rejected'; review_note:string|null; resource_year:number|null; created_at:string }
export type ResourceCategory = 'lecture_notes'|'past_paper'|'cat'|'practical_report'|'assignment'|'revision'|'other'
const client=()=>{if(!supabase)throw new Error('Supabase is not configured.');return supabase}
export async function loadClassUnits(profile:StudentClassProfile):Promise<ClassUnit[]>{
 const {data,error}=await client().from('class_units').select('id,unit_code,unit_name,lecturer_email,invitation_status,created_at').eq('faculty',profile.faculty).eq('course',profile.course).eq('year',profile.year).eq('semester',profile.semester).order('unit_code')
 if(error)throw new Error(error.message);return (data??[]) as ClassUnit[]
}
export async function inviteLecturer(profile:StudentClassProfile,unitCode:string,unitName:string,email:string){
 const {data,error}=await client().rpc('invite_class_unit_lecturer',{p_faculty:profile.faculty,p_course:profile.course,p_year:profile.year,p_semester:profile.semester,p_unit_code:unitCode.trim().toUpperCase(),p_unit_name:unitName.trim(),p_lecturer_email:email.trim().toLowerCase()})
 if(error)throw new Error(error.message);return String(data)
}
export async function loadClassResources(profile:StudentClassProfile):Promise<ClassResource[]>{
 const {data,error}=await client().from('class_resources').select('id,unit_id,unit_code,title,category,original_name,storage_path,uploader_id,status,review_note,resource_year,created_at').eq('faculty',profile.faculty).eq('course',profile.course).eq('year',profile.year).eq('semester',profile.semester).order('created_at',{ascending:false}).limit(100)
 if(error)throw new Error(error.message);return (data??[]) as ClassResource[]
}
function safeFileName(name:string){return name.normalize('NFKD').replace(/[^a-zA-Z0-9._-]+/g,'-').slice(-100)||'resource'}
export async function uploadClassResource(profile:StudentClassProfile,userId:string,file:File,title:string,category:ResourceCategory,unitId:string|null,resourceYear:number|null){
 if(file.size>20*1024*1024)throw new Error('Choose a file smaller than 20 MB.')
 const path=`${userId}/${crypto.randomUUID()}/${safeFileName(file.name)}`
 const {error:uploadError}=await client().storage.from('class-resources').upload(path,file,{contentType:file.type||'application/octet-stream',upsert:false})
 if(uploadError)throw new Error(uploadError.message)
 const unitCode=unitId?((await client().from('class_units').select('unit_code').eq('id',unitId).maybeSingle()).data?.unit_code??null):null
 const {error}=await client().from('class_resources').insert({faculty:profile.faculty,course:profile.course,year:profile.year,semester:profile.semester,unit_id:unitId,unit_code:unitCode,title:title.trim(),category,original_name:file.name,storage_path:path,uploader_id:userId,status:'pending',resource_year:resourceYear})
 if(error){await client().storage.from('class-resources').remove([path]);throw new Error(error.message)}
}
export async function resubmitClassResource(resource:ClassResource,userId:string,file:File,title:string,category:ResourceCategory,resourceYear:number|null){
 if(file.size>20*1024*1024)throw new Error('Choose a file smaller than 20 MB.')
 const path=`${userId}/${crypto.randomUUID()}/${safeFileName(file.name)}`
 const {error:uploadError}=await client().storage.from('class-resources').upload(path,file,{contentType:file.type||'application/octet-stream'})
 if(uploadError)throw new Error(uploadError.message)
 const {error}=await client().from('class_resources').update({title:title.trim(),category,resource_year:resourceYear,original_name:file.name,storage_path:path,status:'pending',review_note:null,reviewed_by:null,reviewed_at:null}).eq('id',resource.id)
 if(error){await client().storage.from('class-resources').remove([path]);throw new Error(error.message)}
 await client().storage.from('class-resources').remove([resource.storage_path])
}
export async function reviewClassResource(id:string,status:'approved'|'rejected',note:string,userId:string){
 const {error}=await client().from('class_resources').update({status,review_note:status==='rejected'?note.trim():null,reviewed_by:userId,reviewed_at:new Date().toISOString()}).eq('id',id)
 if(error)throw new Error(error.message)
}
export async function getClassResourceUrl(path:string){
 const {data,error}=await client().storage.from('class-resources').createSignedUrl(path,90)
 if(error)throw new Error(error.message);return data.signedUrl
}
