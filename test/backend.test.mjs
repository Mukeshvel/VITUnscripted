import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {safeDecision} from '../adaptive.mjs';

test('adaptive output cannot pass an explicit wrong quantity or introduce an unknown action',()=>{
  const context={expected:{dimension:'amount',answer:2},answer:'4'};
  assert.deepEqual(safeDecision(context,{passed:true,barrier:'none',recovery:'replay'}),
    {passed:false,barrier:'amount',recovery:'count'});
  assert.deepEqual(safeDecision(context,{passed:false,barrier:'amount',recovery:'change-dose'}),
    {passed:false,barrier:'amount',recovery:'count'});
  assert.equal(safeDecision({...context,failure:'medical-advice'},null).recovery,'human');
});

test('Supabase request boundary enforces delegated submission, reviewer approval and revocation',async t=>{
  const patient='11111111-1111-1111-1111-111111111111';
  const reviewer='22222222-2222-2222-2222-222222222222';
  const caregiver='33333333-3333-3333-3333-333333333333';
  const records=new Map();
  const gateway=createServer(async(req,res)=>{
    const reply=(status,value)=>{res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(value));};
    if(req.url.startsWith('/auth/v1/user')){
      const id=req.headers.authorization?.slice(7);
      if(![patient,reviewer,caregiver].includes(id)) return reply(401,{});
      return reply(200,{id,app_metadata:id===reviewer?{dosebridge_role:'reviewer'}:{}});
    }
    if(req.headers.apikey!=='sb_secret_testing') return reply(403,{});
    if(req.method==='GET') return reply(200,[...records].map(([patient_id,state])=>({patient_id,state})));
    const chunks=[];
    for await(const chunk of req) chunks.push(chunk);
    const row=JSON.parse(Buffer.concat(chunks));
    records.set(row.patient_id,row.state);
    res.writeHead(204);res.end();
  });
  await new Promise(resolve=>gateway.listen(0,'127.0.0.1',resolve));
  const child=spawn(process.execPath,['server.mjs'],{env:{...process.env,PORT:'0',DEMO_MODE:'true',
    SUPABASE_URL:'http://127.0.0.1:'+gateway.address().port,SUPABASE_PUBLISHABLE_KEY:'sb_publishable_testing',
    SUPABASE_SECRET_KEY:'sb_secret_testing',GEMINI_API_KEY:'',ELEVENLABS_API_KEY:'',ADAPTION_API_KEY:'',TRAINED_MODEL_URL:''},
    stdio:['ignore','pipe','inherit']});
  t.after(async()=>{
    const exit=once(child,'exit');child.kill();await exit;
    await new Promise(resolve=>gateway.close(resolve));
  });
  const [chunk]=await once(child.stdout,'data');
  const base='http://127.0.0.1:'+String(chunk).match(/port (\d+)/)[1];
  async function request(path,{user=patient,target='',body,status=200}={}){
    const response=await fetch(base+path,{method:body?'POST':'GET',headers:{'Content-Type':'application/json',
      Cookie:user?'db_auth='+user+(target?'; db_patient='+target:''):''},...(body?{body:JSON.stringify(body)}:{})});
    const result=await response.json();
    assert.equal(response.status,status,JSON.stringify(result));
    return result;
  }
  await request('/api/state',{user:null,status:401});
  await request('/api/state',{user:caregiver,target:patient,status:403});
  await request('/api/grant',{body:{userId:caregiver,role:'caregiver',allow:true}});
  await request('/api/grant',{body:{userId:reviewer,role:'reviewer',allow:true}});
  const draft=(await request('/api/draft',{user:caregiver,target:patient,body:{source:'caregiver',fixture:'original'}})).draft;
  const body={draftId:draft.id,rows:draft.rows,reviewer:'Fictional Doctor',attest:true,offset:0,
    startDate:new Date(Date.now()+86400000).toISOString().slice(0,10)};
  await request('/api/verify',{body,status:403});
  await request('/api/verify',{user:caregiver,target:patient,body,status:403});
  const verified=await request('/api/verify',{user:reviewer,target:patient,body});
  assert.equal(verified.plan.reviewerId,reviewer);
  assert.equal(records.get(patient).plan.version,verified.plan.version);
  assert.equal(records.get(patient).prescriptions[draft.id].source,'caregiver');
  assert.equal((await request('/api/versions')).changes.length,2);
  await request('/api/grant',{body:{userId:caregiver,role:'caregiver',allow:false}});
  await request('/api/state',{user:caregiver,target:patient,status:403});
});
