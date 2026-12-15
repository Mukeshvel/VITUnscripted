import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {pipeline} from 'node:stream/promises';
import {Readable} from 'node:stream';
import {createWriteStream} from 'node:fs';
import {setTimeout as wait} from 'node:timers/promises';
import {baseline,rubric,safeDecision} from '../adaptive.mjs';
import {assess,adaptiveSource,enabled} from '../providers.mjs';
import {training,heldOut} from './examples.mjs';

const dir='data/adaption';
const endpoint='https://api.prod.adaptionlabs.ai/api/v1';
const digest=value=>createHash('sha256').update(value).digest('hex');
const evidence=async(name,value)=>writeFile(dir+'/'+name+'.json',JSON.stringify(value,null,2)+'\n');
const command=process.argv[2];
await mkdir(dir,{recursive:true});
async function request(path,body){
  if(!process.env.ADAPTION_API_KEY) throw Error('ADAPTION_API_KEY is required.');
  const response=await fetch(endpoint+path,{method:body?'POST':'GET',signal:AbortSignal.timeout(30000),
    headers:{Authorization:'Bearer '+process.env.ADAPTION_API_KEY,'Content-Type':'application/json'},
    ...(body?{body:JSON.stringify(body)}:{})});
  if(!response.ok) throw Error('Adaption '+path+' returned '+response.status);
  return response;
}
async function trainingRun(){
  const rows=training.map(item=>JSON.stringify({prompt:rubric+'\n'+JSON.stringify(item.input),completion:JSON.stringify(item.expected)}));
  const payload=Buffer.from(rows.join('\n')+'\n');
  const dataset=await (await request('/datasets',{source:{name:'dosebridge-synthetic.jsonl',file_format:'jsonl',
    processing_mode:'raw',column_mapping:{prompt:'prompt',completion:'completion'}}})).json();
  const datasetPath='/datasets/'+encodeURIComponent(dataset.dataset_id);
  const uploaded=await fetch(dataset.upload_instructions.url,{method:dataset.upload_instructions.method||'PUT',body:payload,
    signal:AbortSignal.timeout(60000)});
  if(!uploaded.ok) throw Error('Training dataset upload failed.');
  await request(datasetPath+'/upload/complete',{file_size_bytes:payload.length,sha256:digest(payload)});
  await evidence('dataset',{id:dataset.dataset_id,rows:training.length,sha256:digest(payload)});
  let ready=false;
  for(let attempt=0;attempt<36;attempt++){
    const result=await (await request(datasetPath+'/status')).json();
    if(['ready','completed','succeeded','adapted'].includes(result.status)){ready=true;break;}
    if(['failed','error','cancelled'].includes(result.status)) throw Error('Dataset processing failed.');
    await wait(5000);
  }
  if(!ready) throw Error('Dataset not ready. Dataset ID is recorded in data/adaption/dataset.json.');
  const run=await (await request('/autoscientist',{dataset_id:dataset.dataset_id,training_method:'instruction',max_iterations:1,
    ...(process.env.ADAPTION_BASE_MODEL?{model:process.env.ADAPTION_BASE_MODEL}:{})})).json();
  await evidence('run',run);
  console.log(JSON.stringify({runId:run.id,status:run.status,datasetId:dataset.dataset_id}));
}
async function runInfo(download){
  const previous=process.argv[3]||JSON.parse(await readFile(dir+'/run.json','utf8')).id;
  const path='/autoscientist/'+encodeURIComponent(previous);
  const run=await (await request(path)).json();
  await evidence('run',run);
  console.log(JSON.stringify({runId:run.id,status:run.status,downloadAvailable:run.download_available}));
  if(!download) return;
  if(run.status!=='succeeded'||!run.download_available) throw Error('A completed trained checkpoint is not available.');
  const artifact=await request(path+'/download');
  await pipeline(Readable.fromWeb(artifact.body),createWriteStream(dir+'/checkpoint.tar.gz'));
}
async function evaluate(){
  const model=process.argv.includes('--model');
  if(model&&!enabled.adaption) throw Error('Configure a model endpoint before model evaluation.');
  const cases=[];
  for(const item of heldOut){
    const rules=baseline(item.input);
    let raw=null,error=null;
    if(model){
      try{raw=await assess(item.input);}catch{error='model request failed';}
    }
    cases.push({id:item.id,expected:item.expected,baseline:rules,
      ...(model?{raw,error,guarded:safeDecision(item.input,raw)}:{})});
  }
  const score=key=>Object.fromEntries(['passed','barrier','recovery'].map(field=>[field,cases.filter(item=>item[key]?.[field]===item.expected[field]).length]));
  const report={evaluatedAt:new Date().toISOString(),count:cases.length,heldOutSha256:digest(JSON.stringify(heldOut)),trainingRows:training.length,
    baseline:score('baseline'),...(model?{model:adaptiveSource(),raw:score('raw'),guarded:score('guarded')}:{}),cases};
  await evidence(model?'model-evaluation':'baseline-evaluation',report);
  console.log(JSON.stringify({...report,cases:undefined},null,2));
}
if(command==='train') await trainingRun();
else if(command==='status'||command==='download') await runInfo(command==='download');
else if(command==='evaluate') await evaluate();
else throw Error('Use train, status, download, or evaluate [--model].');
