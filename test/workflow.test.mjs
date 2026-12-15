import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtemp,rm,readFile,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {eventsFor,fixture,routine,validateRows} from '../domain.mjs';

test('fixed-offset schedule preserves verified counts, times and days',()=>{
  const rows=validateRows(fixture());
  assert.throws(()=>validateRows([{...rows[0],count:1.5}]));
  assert.throws(()=>validateRows([{...rows[0],times:['08:00','08:00']}]));
  const plan={version:'test',rows,start:0,approvedAt:0};
  const events=eventsFor(plan,6*86400000);
  assert.equal(events.length,10);
  assert.deepEqual(events.slice(0,2).map(e=>e.at),[8*3600000,20*3600000]);
  assert.match(routine(rows[0],0,'ta'),/வட்டம்/);
  assert.match(routine(rows[0],0,'en','amount'),/^1 tablet\.$/);
});

test('demo workflow gates instructions, adapts practice, checks in and renews',async t=>{
  const directory=await mkdtemp(join(tmpdir(),'dosebridge-test-'));
  let child;
  t.after(async()=>{
    if(child?.exitCode===null){
      const exit=once(child,'exit');
      child.kill();
      await exit;
    }
    await rm(directory,{recursive:true,force:true});
  });
  async function launch(){
    child=spawn(process.execPath,['server.mjs'],{env:{...process.env,DATA_DIR:directory,PORT:'0',DEMO_MODE:'true',
      GEMINI_API_KEY:'',ADAPTION_API_KEY:'',ELEVENLABS_API_KEY:'',CAREGIVER_WEBHOOK:''},
      stdio:['ignore','pipe','inherit']});
    const [chunk]=await once(child.stdout,'data');
    return 'http://127.0.0.1:'+String(chunk).match(/port (\d+)/)[1];
  }
  let base=await launch();
  let cookie='';
  async function request(path,body,status=200){
    const response=await fetch(base+path,{method:body===undefined?'GET':'POST',
      headers:{'Content-Type':'application/json',Cookie:cookie},body:body===undefined?undefined:JSON.stringify(body)});
    if(response.headers.get('set-cookie')) cookie=response.headers.get('set-cookie').split(';')[0];
    const result=await response.json();
    assert.equal(response.status,status,JSON.stringify(result));
    return result;
  }
  assert.equal((await fetch(base+'/')).status,200);
  assert.equal((await fetch(base+'/mic-worklet.js')).status,200);
  const empty=await request('/api/state');
  assert.equal(empty.plan,null);
  const profile={lang:'ta',setup:'assisted',vision:'low',reading:'none',hearing:'limited',
    numbers:'guided',mode:'large',duration:'temporary',interaction:'both'};
  assert.deepEqual((await request('/api/profile',profile)).profile,profile);
  await request('/api/profile',{...profile,mode:'invalid'},400);
  await request('/api/agent',{},503);
  await request('/api/draft',{source:'caregiver',fixture:'original'},403);
  await request('/api/caregiver',{authorize:true,label:'fictional-caregiver'});
  const extracted=await request('/api/draft',{source:'caregiver',fixture:'original'});
  assert.equal(extracted.plan,null);
  const startDate=new Date(Date.now()+86400000).toISOString().slice(0,10);
  const verification={draftId:extracted.draft.id,rows:extracted.draft.rows.map((row,i)=>i===0?{...row,meal:'after'}:row),
    reviewer:'Dr. Demo',offset:0,startDate};
  await request('/api/verify',verification,400);
  const active=await request('/api/verify',{...verification,attest:true});
  const version=active.plan.version;
  assert.equal(active.assistance[0],'full');
  assert.equal(active.upcoming.length,8);
  const params={version,index:0};
  await request('/api/teach',{...params,dimension:'medicine',answer:'circle'},400);
  const mismatch=await request('/api/package',{...params,fixture:'Noveli'});
  assert.equal(mismatch.scan.match,false);
  await request('/api/map',{version,scanId:mismatch.scan.id,attached:true},400);
  const matched=await request('/api/package',{...params,fixture:'Lumora'});
  assert.equal(matched.scan.match,true);
  await request('/api/map',{version,scanId:matched.scan.id,attached:true});
  assert.equal((await request('/api/teach',{...params,dimension:'medicine',answer:'triangle'})).attempt.strategy,'tactile');
  for(const [dimension,answer] of [['medicine','circle'],['amount','one'],['time','eight AM']]){
    assert.equal((await request('/api/teach',{...params,dimension,answer})).attempt.passed,true);
  }
  const independent=await request('/api/teach',{...params,dimension:'administration',answer:'After food.'});
  assert.equal(independent.assistance[0],'independent');
  const support=await request('/api/teach',{...params,dimension:'administration',failure:'no-speech'});
  assert.equal(support.assistance[0],'partial');
  const exit=once(child,'exit');
  child.kill();
  await exit;
  const file=join(directory,'state.json');
  const db=JSON.parse(await readFile(file,'utf8'));
  const [session]=Object.values(db);
  session.plan.start=Date.now()-9*3600000;
  session.plan.approvedAt=session.plan.start;
  await writeFile(file,JSON.stringify(db));
  base=await launch();
  const due=await request('/api/state');
  const event=due.due[0];
  assert.ok(due.notices.some(notice=>notice.kind==='followup'));
  assert.ok(due.notices.some(notice=>notice.kind==='escalation'&&notice.recipient==='fictional-caregiver'));
  await request('/api/intake',{version,id:event.id,confirm:false},400);
  const taken=await request('/api/intake',{version,id:event.id,confirm:true});
  assert.ok(taken.due[0].reportedAt);
  assert.equal((await request('/api/intake',{version,id:event.id,confirm:true})).metrics.reported,1);
  const replacement=await request('/api/draft',{source:'patient',fixture:'change'});
  const renewed=await request('/api/verify',{...verification,draftId:replacement.draft.id,rows:replacement.draft.rows,attest:true});
  assert.equal(renewed.changed,true);
  assert.equal(renewed.history[0].name,'Lumora');
  assert.notEqual(renewed.plan.version,version);
  assert.deepEqual(renewed.mapping,{});
  assert.equal(renewed.plan.rows[0].count,2);
  await request('/api/intake',{version,id:event.id,confirm:true},409);
});
