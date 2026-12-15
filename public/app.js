import {routine,marks,markTa} from '/domain.mjs';
import {speak,listen} from '/voice.js';

const $=id=>document.getElementById(id);
const symbols=['●','▲','■','★','◆','♥'];
const dimensions=['medicine','amount','time'];
let state,practice,pending,busy=false,ready=false;
const seen=new Set();
let lang=localStorage.getItem('dosebridge.lang')==='ta'?'ta':'en';
const tr=(en,ta)=>lang==='ta'?ta:en;
const words=()=>({
  personal:tr('PERSONAL MEDICATION GUIDE','தனிப்பட்ட மருந்து வழிகாட்டி'),
  title:tr('Your medicine routine','உங்கள் மருந்து அட்டவணை'),
  intro:tr('Listen to your verified plan, identify your packages, and practice each dose at your own pace.','சரிபார்க்கப்பட்ட மருந்து அட்டவணையைக் கேளுங்கள். மருந்துப் பொதிகளை அடையாளம் கண்டு பயிற்சி செய்யுங்கள்.'),
  talk:tr('Use my voice','பேசுங்கள்'),hear:tr('Hear my routine','அட்டவணையைக் கேளுங்கள்'),
  routine:tr('My medicines','என் மருந்துகள்'),due:tr('Dose check-in','மருந்து எடுத்ததைப் பதிவு செய்யுங்கள்')
});
function node(tag,text,cls){
  const element=document.createElement(tag);
  if(text!==undefined) element.textContent=text;
  if(cls) element.className=cls;
  return element;
}
function button(icon,label,fn){
  const element=node('button');
  element.type='button';
  const glyph=node('span',icon);
  glyph.setAttribute('aria-hidden','true');
  element.append(glyph,document.createTextNode(' '),node('span',label,'readable'));
  element.onclick=()=>run(fn);
  return element;
}
function status(text){$('status').textContent=text;}
async function say(text){
  status(text);
  await speak(text,lang,state?.providers.voice,api);
}
async function run(fn){
  if(busy||!state) return;
  busy=true;
  try {await fn();}
  catch(error){
    status(error.message);
    if(ready){
      try { await say(tr('That step could not be completed. Please try again or ask for help.','இந்தப் படியை முடிக்க முடியவில்லை. மீண்டும் முயற்சிக்கவும் அல்லது உதவி கேட்கவும்.')); }
      catch { status(error.message); }
    }
  }
  finally {busy=false;}
}
async function api(path,body,raw=false){
  const response=await fetch(path,body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  if(!response.ok) throw Error((await response.json()).error);
  return raw?response:response.json();
}
function update(next){
  if(state?.plan?.version!==next.plan?.version){practice=null;pending=null;}
  state=next;
  renderPatient();
}
async function mutate(path,body){
  const next=await api(path,body);
  update(next);
  return next;
}
const version=()=>state.plan?.version;
const marked=i=>lang==='ta'?markTa[i]:marks[i];
const allMapped=()=>state.plan?.rows.map((row,i)=>state.mapping[i]?i:-1).filter(i=>i!==-1)||[];
function guide(i){
  return routine(state.plan.rows[i],i,lang);
}
async function hear(){
  if(!state.plan) return say(tr('A reviewer must approve your prescription first.','முதலில் உங்கள் மருந்துச் சீட்டை ஒருவர் சரிபார்க்க வேண்டும்.'));
  if(!allMapped().length) return say(tr('Match your medicine packages before listening to your routine.','அட்டவணையைக் கேட்கும் முன் மருந்துப் பொதிகளைப் பொருத்துங்கள்.'));
  const messages=allMapped().map(guide);
  if(messages.length!==state.plan.rows.length) messages.push(tr('Some packages still need matching.','சில மருந்துப் பொதிகள் இன்னும் பொருத்தப்படவில்லை.'));
  return say(messages.join(' '));
}
function question(d){
  return {
    medicine:tr('Which marker identifies this medicine?','இந்த மருந்தின் அடையாளம் எது?'),
    amount:tr('How many do you take at one time?','ஒரு முறை எத்தனை எடுக்க வேண்டும்?'),
    time:tr('At what time or times do you take it?','எந்த நேரத்தில் இந்த மருந்தை எடுக்க வேண்டும்?')
  }[d];
}
async function startPractice(i){
  if(!state.mapping[i]) return say(tr('Match the package first.','முதலில் மருந்துப் பொதியைப் பொருத்துங்கள்.'));
  pending=null;
  practice={i,step:0};
  await say(guide(i)+' '+question(dimensions[0]));
}
async function answer(transcript){
  const {i,step}=practice;
  const dimension=dimensions[step];
  const {attempt}=await mutate('/api/teach',{version:version(),index:i,dimension,answer:transcript});
  if(!attempt.passed){
    const focus=attempt.strategy==='repeat'?undefined:dimension;
    const cue=attempt.strategy==='tactile'?tr('Feel the raised marker on the package.','பொதியின் மேடான அடையாளத்தைத் தொட்டுப் பாருங்கள்.'):
      attempt.strategy==='isolate'?tr('Let us practice one part.','ஒரு பகுதியை மட்டும் பயிற்சி செய்வோம்.'):tr('Let us try again.','மீண்டும் முயற்சி செய்வோம்.');
    return say(cue+' '+routine(state.plan.rows[i],i,lang,focus)+' '+question(dimension));
  }
  practice.step++;
  if(practice.step===dimensions.length){
    practice=null;
    return say(tr('Practice complete. You identified the medicine, amount and time.','பயிற்சி முடிந்தது. மருந்து, அளவு மற்றும் நேரத்தைச் சரியாகச் சொன்னீர்கள்.'));
  }
  return say(tr('Correct. ','சரி. ')+question(dimensions[practice.step]));
}
function dueItem(){
  return state.due.find(event=>!event.reportedAt && state.mapping[event.index]);
}
async function askIntake(event){
  practice=null;
  pending=event;
  renderPatient();
  await say(tr('Confirm only if you already took this scheduled dose. Say confirm or cancel. ',
    'இந்த நேரத்திற்கான மருந்தை எடுத்திருந்தால் மட்டும் உறுதி என்று சொல்லுங்கள். இல்லையெனில் வேண்டாம் என்று சொல்லுங்கள். ')+doseLabel(event));
}
async function confirmIntake(event){
  await mutate('/api/intake',{version:version(),id:event.id,confirm:true});
  pending=null;
  await say(tr('Your report was saved.','உங்கள் பதிவு சேமிக்கப்பட்டது.'));
}
function doseLabel(event){
  return state.plan.rows[event.index].name+' · '+new Intl.DateTimeFormat(lang==='ta'?'ta-IN':'en-IN',{dateStyle:'medium',timeStyle:'short'}).format(event.at);
}
async function uploadImage(file){
  if(file.size>5_900_000) throw Error('Choose a photo smaller than 5.9 MB.');
  if(!['image/jpeg','image/png','image/webp'].includes(file.type)) throw Error('Choose a JPEG, PNG or WebP photo.');
  const data=await new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(reader.result.split(',')[1]);
    reader.onerror=reject;
    reader.readAsDataURL(file);
  });
  return {mimeType:file.type,data};
}
async function scan(i,b){
  const {scan}=await mutate('/api/package',{version:version(),index:i,...b});
  if(!scan.match) return say(tr('Package match could not be confirmed. Ask for help and try again.','மருந்துப் பொதியை உறுதி செய்ய முடியவில்லை. உதவி கேட்டு மீண்டும் முயலுங்கள்.'));
  practice=null;
  pending=scan;
  renderPatient();
  await say(tr('The label matches. Ask a helper to check the package if needed. Attach the raised '+marked(i)+' marker and say attached.',
    'பெயர் பொருந்துகிறது. தேவைப்பட்டால் உதவியாளரிடம் சரிபார்க்கச் சொல்லுங்கள். '+marked(i)+' அடையாளத்தை ஒட்டி, ஒட்டிவிட்டேன் என்று சொல்லுங்கள்.'));
}
async function map(scan){
  await mutate('/api/map',{version:version(),scanId:scan.id,attached:true});
  pending=null;
  renderPatient();
  await say(tr('Package marker saved. ','மருந்துப் பொதியின் அடையாளம் சேமிக்கப்பட்டது. ')+guide(scan.index));
}
const help=()=>tr('Say routine, scan, practice, dose, upload, or cancel. Say a medicine name or marker with scan or practice to select it.',
  'அட்டவணை, படம், பயிற்சி, மருந்து பதிவு, பதிவேற்று அல்லது வேண்டாம் என்று சொல்லுங்கள். படம் அல்லது பயிற்சியுடன் மருந்தின் பெயர் அல்லது அடையாளத்தைச் சொல்லலாம்.');
async function dispatch(text){
  const command=text.toLowerCase().trim().replace(/[.!?。]+$/u,'');
  if(['cancel','stop','வேண்டாம்','நிறுத்து'].includes(command)){
    pending=null;practice=null;renderPatient();
    return say(tr('Cancelled.','நிறுத்தப்பட்டது.'));
  }
  if(pending?.match && ['attached','ஒட்டிவிட்டேன்'].includes(command)) return map(pending);
  if(pending?.at && ['confirm','உறுதி'].includes(command)) return confirmIntake(pending);
  if(['help','உதவி'].includes(command)) return say(help());
  if(['routine','அட்டவணை'].includes(command)) return hear();
  if(['upload','பதிவேற்று'].includes(command)){
    $('setup').open=true;
    if(document.body.classList.contains('icon-mode')) $('mode').click();
    return say(tr('Open prescription setup to take a photo using the prescription photo button, then select Extract prescription.',
      'மருந்துச் சீட்டு அமைப்பைத் திறந்து புகைப்படம் எடுக்கும் பொத்தானைப் பயன்படுத்துங்கள். பிறகு மருந்துச் சீட்டைப் பதிவேற்றுங்கள்.'));
  }
  if(['dose','மருந்து பதிவு'].includes(command)){
    const event=dueItem();
    return event?askIntake(event):say(tr('No mapped dose is awaiting a report.','பதிவு செய்ய வேண்டிய மருந்து இப்போது இல்லை.'));
  }
  const action=/^(scan|practice|படம்|பயிற்சி)(?:\s+(.+))?$/u.exec(command);
  if(action){
    const scanning=['scan','படம்'].includes(action[1]);
    const target=state.plan?.rows.findIndex((row,i)=>[row.name.toLowerCase(),marks[i],markTa[i]].includes(action[2]));
    const i=action[2]?target:scanning?state.plan?.rows.findIndex((row,index)=>!state.mapping[index]):allMapped()[0];
    if(i===undefined||i<0) return say(help());
    if(scanning){
      $('scan-'+i).scrollIntoView({block:'center'});
      $('scan-'+i).focus();
      return say(tr('Use the focused camera control to photograph the '+state.plan.rows[i].name+' package.',
        state.plan.rows[i].name+' மருந்துப் பொதியைப் படம் எடுக்க கேமரா பொத்தானைப் பயன்படுத்துங்கள்.'));
    }
    return startPractice(i);
  }
  if(practice) return answer(text);
  return say(help());
}
function renderPatient(){
  const labels=words();
  document.querySelectorAll('[data-label]').forEach(el=>{el.textContent=labels[el.dataset.label];});
  $('revision').className='readable';
  $('revision').textContent=state.changed?tr('Updated prescription','புதுப்பிக்கப்பட்ட மருந்துச் சீட்டு'):state.plan?tr('Verified prescription','சரிபார்க்கப்பட்ட மருந்துச் சீட்டு'):'';
  const cards=$('routine');
  cards.replaceChildren();
  if(!state.plan){
    const empty=node('div',undefined,'empty');
    empty.append(node('p',tr('Your routine appears after prescription review.','மருந்துச் சீட்டை சரிபார்த்த பிறகு அட்டவணை தோன்றும்.'),'readable'));
    if(state.demo) empty.append(button('＋',tr('Open demo setup','மாதிரி அமைப்பைத் திற'),()=>{$('setup').open=true;$('demo').focus();}));
    cards.append(empty);
  }
  state.plan?.rows.forEach((row,i)=>{
    const item=node('article',undefined,'card');
    const top=node('div',undefined,'card-top');
    const marker=node('div',symbols[i],'mark');
    marker.setAttribute('role','img'); marker.setAttribute('aria-label',marked(i));
    top.append(marker,node('span',state.mapping[i]?tr('Package mapped','பொதி பொருத்தப்பட்டது'):tr('Match package','பொதியைப் பொருத்துங்கள்'),'pill readable'));
    const label=node('h3',row.name,'readable');
    item.append(top,label);
    if(state.mapping[i]) item.append(node('p',guide(i),'readable'));
    const actions=node('div',undefined,'actions');
    const file=node('input');
    file.id='package-file-'+i;file.type='file';file.accept='image/jpeg,image/png,image/webp';
    file.setAttribute('capture','environment');
    file.className='sr';
    file.setAttribute('aria-label',tr('Camera for ','கேமரா: ')+row.name);
    file.onchange=()=>{const photo=file.files[0];if(photo) run(async()=>scan(i,{image:await uploadImage(photo)}));};
    const camera=button('▣',tr('Scan package','பொதியைப் படம் எடு'),()=>file.click());
    camera.id='scan-'+i;
    file.tabIndex=-1;
    actions.append(camera,file);
    if(state.demo&&!state.mapping[i]) actions.append(button('▤','Mock package',()=>scan(i,{fixture:row.name})));
    if(pending?.match&&pending.index===i) actions.append(button('✓',tr('Marker attached','அடையாளம் ஒட்டப்பட்டது'),()=>map(pending)));
    if(state.mapping[i]){
      actions.append(button('◖))',tr('Listen','கேளுங்கள்')+' '+row.name,()=>say(guide(i))),
        button('↻',tr('Practice','பயிற்சி')+' '+row.name,()=>startPractice(i)));
      const latest=dimensions.map(d=>state.attempts.findLast(a=>a.index===i&&a.dimension===d));
      item.append(node('p',latest.every(a=>a?.passed)?tr('Rehearsal complete','பயிற்சி முடிந்தது'):
        latest.some(a=>a&&!a.passed)?tr('Guided practice','வழிகாட்டும் பயிற்சி'):tr('Practice available','பயிற்சி உள்ளது'),'readable'));
    }
    item.append(actions);cards.append(item);
  });
  $('due').replaceChildren();
  for(const event of state.due.slice(0,10)){
    const row=node('div',undefined,'dose');
    row.append(node('span',doseLabel(event),'readable'));
    if(event.reportedAt) row.append(node('span',tr('Reported taken','எடுத்ததாகப் பதிவு'),'pill readable'));
    else if(state.mapping[event.index]){
      row.append(button('✓',tr('Report taken','எடுத்ததாகப் பதிவு செய்'),()=>askIntake(event)));
      if(pending?.id===event.id) row.append(button('✓✓',tr('Confirm report','பதிவை உறுதி செய்'),()=>confirmIntake(event)));
    } else row.append(node('span',tr('Package needs matching','பொதியைப் பொருத்த வேண்டும்'),'readable'));
    $('due').append(row);
  }
  if(!state.due.length) $('due').append(node('p',tr('No doses are due yet.','தற்போது மருந்து நேரம் இல்லை.'),'empty readable'));
  $('demo').hidden=$('change').hidden=!state.demo;
  $('care-state').textContent=state.caregiver?'Caregiver authorized.':'Caregiver authorization is off.';
  const {attempts,passed,reported,escalations}=state.metrics;
  $('results').replaceChildren(node('p',passed+' of '+attempts+' rehearsal answers passed · '+reported+' doses reported · '+escalations+' caregiver alerts'));
  for(const notice of state.notices.filter(n=>n.kind==='escalation').slice(-10).reverse()){
    $('results').append(node('p',new Date(notice.event.at).toLocaleString()+' · '+notice.recipient+' · '+(notice.sentAt?'Delivered to relay':'In-app alert')));
  }
}
function labeled(text,input){const label=node('label',text);label.append(input);return label;}
function renderReview(){
  const root=$('review');root.replaceChildren();
  const draft=state.draft;
  if(!draft) return;
  const form=node('form');form.className='review-form';
  form.append(node('h2','Review against source'),node('p','Submitted by '+draft.source+' · '+draft.provider));
  if(draft.original.image){
    const img=node('img');img.className='original';img.alt='Original fictional prescription';
    img.src='data:'+draft.original.image.mimeType+';base64,'+draft.original.image.data; form.append(img);
  } else form.append(node('p',draft.original.text));
  for(const issue of draft.issues) form.append(node('p',issue,'status'));
  const rows=[];
  function addRow(values={}){
    const group=node('div',undefined,'review-row');
    const fields={};
    for(const [key,label] of Object.entries({name:'Name',count:'Dose count',unit:'Unit (tablet or capsule)',times:'Times (comma-separated)',days:'Days'})){
      const input=node('input');input.required=true;
      input.value=Array.isArray(values[key])?values[key].join(', '):values[key]??'';
      fields[key]=input;group.append(labeled(label,input));
    }
    rows.push(fields);
    group.append(button('−','Remove medicine',()=>{rows.splice(rows.indexOf(fields),1);group.remove();}));
    form.insertBefore(group,add);
  }
  const add=button('＋','Add medicine',()=>addRow());
  form.append(add);
  for(const row of draft.rows) addRow(row||{});
  const reviewer=node('input');reviewer.required=true;reviewer.maxLength=100;
  const startDate=node('input');startDate.type='date';startDate.required=true;
  const tomorrow=new Date();
  tomorrow.setDate(tomorrow.getDate()+1);
  startDate.value=[tomorrow.getFullYear(),String(tomorrow.getMonth()+1).padStart(2,'0'),String(tomorrow.getDate()).padStart(2,'0')].join('-');
  const key=node('input');key.type='password';key.autocomplete='off';key.required=!state.demo;
  const attestation=node('input');attestation.type='checkbox';attestation.required=true;
  const check=node('label',undefined,'check');
  check.append(attestation,document.createTextNode('I checked every medicine, dose, time and duration against this source.'));
  const restart=node('input');restart.type='checkbox';
  const restartLabel=node('label',undefined,'check');
  restartLabel.append(restart,document.createTextNode('Start a renewed plan even if all medicine instructions match.'));
  form.append(labeled('Reviewer name',reviewer),labeled('Reviewer key',key),labeled('Verified start date (local time)',startDate));
  if(state.plan) form.append(restartLabel);
  form.append(check,node('button','Approve verified plan'));
  form.onsubmit=event=>{
    event.preventDefault();
    run(async()=>{
      const verified=rows.map(({name,count,unit,times,days})=>({name:name.value,count:Number(count.value),unit:unit.value.trim(),times:times.value.split(',').map(t=>t.trim()),days:Number(days.value)}));
      const prior=version();
      await mutate('/api/verify',{draftId:draft.id,rows:verified,reviewer:reviewer.value,key:key.value,attest:attestation.checked,
        startDate:startDate.value,offset:new Date(startDate.value+'T12:00:00').getTimezoneOffset(),restart:restart.checked});
      renderReview();
      await say(prior&&version()!==prior?tr('Your prescription changed. Match your packages and practice again.','மருந்துச் சீட்டு மாறியுள்ளது. பொதிகளைப் பொருத்தி மீண்டும் பயிற்சி செய்யுங்கள்.'):
        tr('Prescription verified. Match your packages to begin.','மருந்துச் சீட்டு சரிபார்க்கப்பட்டது. தொடங்க மருந்துப் பொதிகளைப் பொருத்துங்கள்.'));
    });
  };
  root.append(form);
}
async function submit(fixture){
  const form=new FormData($('acquire'));
  const body={source:form.get('source'),key:form.get('key'),text:form.get('text'),fixture};
  const photo=$('prescription-file').files[0];
  if(photo&&!fixture) body.image=await uploadImage(photo);
  status('Extracting prescription…');
  await mutate('/api/draft',body);
  renderReview();
  status('Draft ready for human review.');
  $('review').scrollIntoView({block:'nearest'});
}
$('acquire').onsubmit=e=>{e.preventDefault();run(()=>submit());};
$('demo').onclick=()=>run(()=>submit('original'));
$('change').onclick=()=>run(()=>submit('change'));
$('care').onsubmit=e=>{
  e.preventDefault();
  const form=new FormData(e.currentTarget);
  run(async()=>{await mutate('/api/caregiver',{authorize:form.get('consent')==='on',label:form.get('label')});status('Caregiver authorized.');});
};
$('revoke').onclick=()=>run(async()=>{await mutate('/api/caregiver',{authorize:false});status('Caregiver authorization revoked.');});
$('mode').onclick=()=>{
  const value=document.body.classList.toggle('icon-mode');
  $('mode').setAttribute('aria-pressed',String(value));
  $('mode').querySelector('span').className=value?'sr':'';
  if(value) $('setup').open=false;
};
$('lang').value=lang;
$('lang').onchange=()=>{
  lang=$('lang').value;
  document.documentElement.lang=lang;
  localStorage.setItem('dosebridge.lang',lang);
  if(state) renderPatient();
  run(()=>say(tr('English. ','தமிழ். ')+help()));
};
document.documentElement.lang=lang;
$('listen').onclick=()=>run(async()=>{ready=true;await hear();});
$('mic').onclick=()=>run(async()=>{
  ready=true;$('mic').setAttribute('aria-pressed','true');
  try {
    status(tr('Connecting microphone…','ஒலிவாங்கி இணைக்கப்படுகிறது…'));
    const value=await listen(lang,state.providers.voice,api,()=>status(tr('Listening…','கேட்கிறது…')));
    await dispatch(value);
  } finally {$('mic').setAttribute('aria-pressed','false');}
});
try {
  update(await api('/api/state'));
  renderReview();
  setInterval(()=>run(async()=>{
    const prior=version();
    const next=await api('/api/state');
    const changedVersion=prior&&next.plan?.version!==prior;
    const dueChanged=JSON.stringify(next.due)!==JSON.stringify(state.due);
    const draftChanged=next.draft?.id!==state.draft?.id;
    if(changedVersion||dueChanged||draftChanged||next.plan?.version!==prior) update(next);
    else state=next;
    if(draftChanged) renderReview();
    if(changedVersion&&ready) return say(tr('Your prescription changed. Match your packages and practice again.','மருந்துச் சீட்டு மாறியுள்ளது. பொதிகளைப் பொருத்தி மீண்டும் பயிற்சி செய்யுங்கள்.'));
    const alert=state.notices.findLast(n=>n.kind!=='escalation'&&!seen.has(n.id)&&state.due.some(e=>e.id===n.event.id&&!e.reportedAt));
    if(alert&&ready){
      state.notices.filter(n=>n.event.id===alert.event.id).forEach(n=>seen.add(n.id));
      await say((alert.kind==='followup'?tr('A scheduled dose is still unconfirmed. ','மருந்து எடுத்த பதிவு இன்னும் இல்லை. '):
        tr('It is time to check your scheduled dose. ','மருந்து நேரத்தைச் சரிபாருங்கள். '))+doseLabel(alert.event));
    }
  }),15000);
} catch(error){status(error.message);}
