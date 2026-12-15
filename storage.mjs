import {mkdir,readFile,rename,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';

const {SUPABASE_URL:url,SUPABASE_PUBLISHABLE_KEY:publicKey,SUPABASE_SECRET_KEY:secret}=process.env;
export const hosted=Boolean(url&&publicKey&&secret);
if((url||publicKey||secret)&&!hosted) throw Error('Configure all three Supabase environment variables.');
if(hosted&&!/^https:\/\/[^/?#]+\/?$/.test(url)&&!/^http:\/\/(localhost|127\.0\.0\.1):\d+\/?$/.test(url)) throw Error('Invalid Supabase project URL.');
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
export const isId=value=>typeof value==='string'&&uuid.test(value);
async function request(path,{key,token,body,method='GET',prefer}){
  let response;
  try{
    response=await fetch(url.replace(/\/$/,'')+path,{method,signal:AbortSignal.timeout(12000),
      headers:{apikey:key,'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{}),...(prefer?{Prefer:prefer}:{})},
      ...(body?{body:JSON.stringify(body)}:{})});
  }catch{throw Object.assign(Error('Supabase is unavailable.'),{status:503});}
  if(!response.ok){
    const auth=path.startsWith('/auth')&&[400,401,403,422].includes(response.status);
    throw Object.assign(Error(auth?'Sign in with a valid Supabase account.':'Supabase request failed.'),{status:auth?401:503});
  }
  const payload=await response.text();
  return payload?JSON.parse(payload):null;
}
export function signIn(email,password){
  return request('/auth/v1/token?grant_type=password',{key:publicKey,method:'POST',body:{email,password}});
}
export function authUser(token){
  if(typeof token!=='string'||!token) throw Object.assign(Error('Sign in to access DoseBridge.'),{status:401});
  return request('/auth/v1/user',{key:publicKey,token});
}
function data(path,options={}){
  return request('/rest/v1/dosebridge_records'+path,{key:secret,...(secret.startsWith('sb_secret_')?{}:{token:secret}),...options});
}
export async function openStorage(){
  if(hosted){
    const db={};
    for(let offset=0;;offset+=100){
      const page=await data('?select=patient_id,state&order=patient_id&limit=100&offset='+offset);
      for(const row of page) db[row.patient_id]=row.state;
      if(page.length<100) break;
    }
    return {db,write:(id,state)=>data('?on_conflict=patient_id',{method:'POST',prefer:'resolution=merge-duplicates,return=minimal',
      body:{patient_id:id,state,updated_at:new Date().toISOString()}})};
  }
  const dir=resolve(process.env.DATA_DIR||'data');
  await mkdir(dir,{recursive:true});
  const file=resolve(dir,'state.json');
  const db=await readFile(file,'utf8').then(JSON.parse).catch(error=>{
    if(error.code==='ENOENT') return {};
    throw error;
  });
  let writes=Promise.resolve();
  return {db,write:()=>{
    const snapshot=JSON.stringify(db);
    writes=writes.catch(()=>{}).then(async()=>{
      await writeFile(file+'.tmp',snapshot,{mode:0o600});
      await rename(file+'.tmp',file);
    });
    return writes;
  }};
}
