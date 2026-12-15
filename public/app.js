import {routine,marks,markTa,dimensionsFor,administrationText} from '/domain.mjs';
import {speak,listen,stopSpeaking} from '/voice.js';
import {connectAgent} from '/agent.js';

const $=id=>document.getElementById(id);
const symbols=['●','▲','■','★','◆','♥'];
let state,practice,pending,busy=false,ready=false;
let agent,agentStarting=false,transcript='',agentTurn=0,handledTurn=0,slow=false,lastSpeech='';
let screen='home',selected=0,guidance=0;
const seen=new Set();
let lang=localStorage.getItem('dosebridge.lang')==='en'?'en':'ta';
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
  lastSpeech=text;
  const source=await speak(text,lang,state?.providers.voice,api,slow);
  if(source) $('speech-source').textContent=source==='elevenlabs'?'Speech playback: ElevenLabs':'Speech playback: browser fallback (requires a device voice).';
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
  if(state?.plan?.version!==next.plan?.version){practice=null;pending=null;selected=0;guidance=0;screen='home';}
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
  const compiled=await api('/api/routine?version='+encodeURIComponent(version())+'&lang='+lang);
  const messages=compiled.medicines.map(item=>item.instruction).filter(Boolean);
  if(messages.length!==state.plan.rows.length) messages.push(tr('Some packages still need matching.','சில மருந்துப் பொதிகள் இன்னும் பொருத்தப்படவில்லை.'));
  return say(messages.join(' '));
}
function question(d){
  return {
    medicine:tr('Which marker identifies this medicine?','இந்த மருந்தின் அடையாளம் எது?'),
    amount:tr('How many do you take at one time?','ஒரு முறை எத்தனை எடுக்க வேண்டும்?'),
    time:tr('At what time or times do you take it?','எந்த நேரத்தில் இந்த மருந்தை எடுக்க வேண்டும்?'),
    administration:tr('How should you take this medicine?','இந்த மருந்தை எப்படி எடுக்க வேண்டும்?')
  }[d];
}
async function startPractice(i){
  if(!state.mapping[i]) return say(tr('Match the package first.','முதலில் மருந்துப் பொதியைப் பொருத்துங்கள்.'));
  pending=null;
  practice={i,step:0};
  selected=i;screen='practice';renderPatient();
  await say(tr('This is practice only. Leave the medicine in its package. ','இது பயிற்சி மட்டும். மருந்தைப் பொதியிலேயே வையுங்கள். ')+guide(i)+' '+question('medicine'));
}
async function answer(transcript,failure){
  const {i,step}=practice;
  const dimensions=dimensionsFor(state.plan.rows[i]);
  const dimension=dimensions[step];
  const {attempt}=await mutate('/api/teach',{version:version(),index:i,dimension,answer:transcript,failure});
  if(!attempt.passed){
    if(attempt.recovery==='human'){
      await mutate('/api/assistance',{reason:'rehearsal'});
      return say(tr('Ask your caregiver or healthcare professional for help.','உதவியாளரிடமோ மருத்துவ நிபுணரிடமோ உதவி கேளுங்கள்.'));
    }
    if(attempt.recovery==='slow') slow=true;
    if(attempt.recovery==='modality') $('patient-mic')?.focus();
    const focus=attempt.strategy==='repeat'?undefined:dimension;
    const cue=attempt.strategy==='tactile'&&state.mapping[i].tactile!==false?tr('Feel the raised marker on the package.','பொதியின் மேடான அடையாளத்தைத் தொட்டுப் பாருங்கள்.'):
      attempt.strategy==='isolate'?tr('Let us practice one part.','ஒரு பகுதியை மட்டும் பயிற்சி செய்வோம்.'):tr('Let us try again.','மீண்டும் முயற்சி செய்வோம்.');
    return say(cue+' '+routine(state.plan.rows[i],i,lang,focus)+' '+question(dimension));
  }
  practice.step++;
  if(practice.step===dimensions.length){
    practice=null;
    screen='medicine';renderPatient();
    return say(tr('Practice complete. You explained your verified routine.','பயிற்சி முடிந்தது. உங்கள் மருந்து அட்டவணையைச் சரியாக விளக்கினீர்கள்.'));
  }
  renderPatient();
  return say(tr('Correct. ','சரி. ')+question(dimensions[practice.step]));
}
function dueItem(){
  return state.due.find(event=>event.status==='unconfirmed' && state.mapping[event.index]);
}
async function askIntake(event){
  practice=null;
  pending=event;
  screen='dose';
  renderPatient();
  await say(tr('Confirm only if you already took this scheduled dose. Say confirm or cancel. ',
    'இந்த நேரத்திற்கான மருந்தை எடுத்திருந்தால் மட்டும் உறுதி என்று சொல்லுங்கள். இல்லையெனில் வேண்டாம் என்று சொல்லுங்கள். ')+doseLabel(event));
}
async function confirmIntake(event){
  await mutate('/api/intake',{version:version(),id:event.id,confirm:true});
  pending=null;
  screen='dose';renderPatient();
  await say(tr('Your report was saved.','உங்கள் பதிவு சேமிக்கப்பட்டது.'));
}
function doseLabel(event){
  return state.plan.rows[event.index].name+' · '+new Intl.DateTimeFormat(lang==='ta'?'ta-IN':'en-IN',
    {dateStyle:'medium',timeStyle:'short',timeZone:'UTC'}).format(event.at-(state.plan.offset||0)*60000);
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
async function uploadPrescription(file){
  if(file.type!=='application/pdf') return {image:await uploadImage(file)};
  if(file.size>5_900_000) throw Error('Choose a PDF smaller than 5.9 MB.');
  const url=await new Promise((resolve,reject)=>{
    const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(file);
  });
  return {document:{mimeType:file.type,data:url.split(',')[1]}};
}
async function readBarcode(file){
  if(!('BarcodeDetector' in window)) return undefined;
  try{
    const formats=await window.BarcodeDetector.getSupportedFormats();
    const supported=['qr_code','ean_13','ean_8','upc_a','upc_e','code_128','data_matrix'].filter(format=>formats.includes(format));
    if(!supported.length) return undefined;
    const found=await new window.BarcodeDetector({formats:supported}).detect(file);
    return found.length===1?found[0].rawValue:undefined;
  }catch{return undefined;}
}
async function scan(i,b){
  const {scan}=await mutate('/api/package',{version:version(),index:i,...b});
  if(!scan.match){
    pending=null;screen='mismatch';renderPatient();
    navigator.vibrate?.([120,80,120]);
    return say(tr('Package match could not be confirmed. Ask for help and try again.','மருந்துப் பொதியை உறுதி செய்ய முடியவில்லை. உதவி கேட்டு மீண்டும் முயலுங்கள்.'));
  }
  practice=null;
  pending=scan;
  screen='medicine';
  renderPatient();
  await say(tr('The label matches. Attach a raised '+marked(i)+' and say attached, or choose the visual marker.',
    'பெயர் பொருந்துகிறது. மேடான '+marked(i)+' அடையாளத்தை ஒட்டலாம் அல்லது பட அடையாளத்தைத் தேர்ந்தெடுக்கலாம்.'));
}
async function map(scan,tactile=true){
  await mutate('/api/map',{version:version(),scanId:scan.id,attached:true,tactile});
  pending=null;
  screen='medicine';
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
  if(/\b(?:medical advice|missed dose|double dose|call (?:a|the) doctor|should i (?:stop|double|skip))\b/i.test(command)){
    await mutate('/api/assistance',{reason:'medical-question'});
    return say(t('Ask a healthcare professional for help.','மருத்துவ நிபுணரிடம் உதவி கேளுங்கள்.'));
  }
  if(['repeat','again','மீண்டும்'].includes(command)) return lastSpeech?say(lastSpeech):hear();
  if(['slower','slow down','மெதுவாக'].includes(command)){slow=true;return lastSpeech?say(lastSpeech):hear();}
  if(['history','வரலாறு'].includes(command)) return go('history');
  if(['upcoming','next dose','அடுத்த மருந்து'].includes(command)) return go('dose');
  if(['settings','preferences','அமைப்பு'].includes(command)) return openProfile();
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
      selected=i;screen='medicine';renderPatient();
      $('patient-camera')?.focus();
      return say(tr('Use the focused camera control to photograph the '+state.plan.rows[i].name+' package.',
        state.plan.rows[i].name+' மருந்துப் பொதியைப் படம் எடுக்க கேமரா பொத்தானைப் பயன்படுத்துங்கள்.'));
    }
    return startPractice(i);
  }
  if(practice) return answer(text);
  return say(help());
}
const glyph=(icon,label,fn)=>button(icon,label,fn);
const t=(en,ta)=>tr(en,ta);
const profiles=[
 ['lang','Language · மொழி','மொழி',['ta','தமிழ்','தமிழ்'],['en','English','ஆங்கிலம்']],
 ['setup','Who is setting up DoseBridge?','யார் அமைக்கிறார்?',['independent','I am setting it up','நானே அமைக்கிறேன்'],['assisted','I have a caregiver helping me','உதவியாளர் என்னுடன் இருக்கிறார்']],
 ['vision','How well can you see the screen?','திரையை எவ்வளவு தெளிவாகப் பார்க்க முடிகிறது?',['clear','Clearly','தெளிவாக'],['low','I need larger visuals','பெரிய படங்கள் தேவை'],['blind','I rely on sound or touch','ஒலி அல்லது தொடுதலைப் பயன்படுத்துகிறேன்']],
 ['reading','How comfortable are you reading?','படிப்பது எவ்வளவு எளிது?',['comfortable','Comfortable','எளிது'],['limited','I prefer pictures','படங்கள் விருப்பம்'],['none','I use audio or symbols','ஒலி அல்லது அடையாளங்கள் விருப்பம்']],
 ['hearing','How well can you hear guidance?','ஒலி வழிகாட்டலைக் கேட்க முடிகிறதா?',['clear','I hear it clearly','தெளிவாகக் கேட்கிறது'],['limited','I need visual and vibration cues','படங்களும் அதிர்வும் தேவை']],
 ['numbers','Do you want help counting medicine?','மருந்தை எண்ண உதவி வேண்டுமா?',['comfortable','I can count independently','நானே எண்ண முடியும்'],['guided','Show one at a time','ஒன்றாகக் காட்டுங்கள்']],
 ['interaction','How do you want to interact?','எப்படிப் பயன்படுத்த விரும்புகிறீர்கள்?',['both','Voice and touch','பேச்சும் தொடுதலும்'],['voice','Voice first','பேச்சு முதலில்'],['touch','Touch first','தொடுதல் முதலில்']],
 ['mode','Choose a display mode','திரை முறையைத் தேர்ந்தெடுங்கள்',['combined','Visual and voice','படங்களும் ஒலியும்'],['contrast','High contrast','அதிக நிற வேறுபாடு'],['large','Enlarged visuals','பெரிய படங்கள்'],['voice','Voice dominant','ஒலிக்கு முன்னுரிமை']],
 ['duration','Are these needs temporary or ongoing?','இந்தத் தேவைகள் தற்காலிகமா?',['ongoing','Ongoing','தொடர்ந்து'],['temporary','Temporary','தற்காலிகம்']]
];
let profileStep=0,preferenceDraft;
function applyProfile(profile){
  const mode=profile?.mode||'combined';
  document.body.dataset.patientMode=mode;
  const hearing=profile?.hearing==='limited';
  document.body.classList.toggle('vibration-guide',hearing);
}
function openProfile(){
  preferenceDraft=Object.fromEntries(profiles.map(([key,,,first])=>[key,state.profile?.[key]||first[0]]));
  if(!state.profile) preferenceDraft.lang=lang;
  profileStep=0;
  $('onboarding').showModal();
  paintProfile();
  return speakProfile();
}
function profileLabel(key,entry){
  if(key==='lang') return entry[1];
  return t(entry[1],entry[2]);
}
function paintProfile(){
  const [key,en,ta,...choices]=profiles[profileStep];
  const root=$('profile-step');
  root.replaceChildren(node('h3',t(en,ta)));
  const options=node('div',undefined,'profile-options');
  for(const entry of choices){
    const radio=node('input');
    radio.type='radio';radio.name='profile-option';radio.value=entry[0];radio.checked=preferenceDraft[key]===entry[0];
    radio.onchange=()=>choosePreference(entry[0]);
    const label=node('label');label.append(radio,document.createTextNode(profileLabel(key,entry)));options.append(label);
  }
  root.append(options);
  $('profile-back').disabled=profileStep===0;
  $('profile-back').setAttribute('aria-label',t('Previous question','முந்தைய கேள்வி'));
  $('profile-next').setAttribute('aria-label',t('Next or save','அடுத்து அல்லது சேமி'));
  $('profile-listen').setAttribute('aria-label',t('Hear choices','தேர்வுகளைக் கேளுங்கள்'));
  $('profile-close').setAttribute('aria-label',t('Close setup','அமைப்பை மூடு'));
  const mic=glyph('🎙',t('Say a choice','தேர்வைச் சொல்லுங்கள்'),async()=>{
    const value=await listen(lang,state.providers.voice,api,()=>status(t('Listening…','கேட்கிறது…')));
    const normalized=value.trim().toLowerCase().replace(/[.!?]+$/u,'');
    const chosen=choices.find((entry,index)=>[entry[0],entry[1].toLowerCase(),entry[2],String(index+1),
      ['one','two','three','four'][index],['ஒன்று','இரண்டு','மூன்று','நான்கு'][index]].includes(normalized));
    if(chosen){choosePreference(chosen[0]);await nextPreference();}
    else await speakProfile();
  });
  root.append(mic);
}
function choosePreference(value){
  const key=profiles[profileStep][0];
  preferenceDraft[key]=value;
  if(key==='lang'){
    lang=value;$('lang').value=lang;document.documentElement.lang=lang;
    localStorage.setItem('dosebridge.lang',lang);paintProfile();
  }
  if(key==='vision') preferenceDraft.mode=value==='blind'?'voice':value==='low'?'large':'combined';
}
async function speakProfile(){
  const [key,en,ta,...choices]=profiles[profileStep];
  const options=choices.map((entry,i)=>(i+1)+'. '+profileLabel(key,entry)).join('. ');
  await say(t(en,ta)+' '+options+'. '+t('Say a choice number or tap an option.','தேர்வின் எண்ணைச் சொல்லுங்கள் அல்லது தொடுங்கள்.'));
}
async function nextPreference(){
  if(profileStep<profiles.length-1){profileStep++;paintProfile();await speakProfile();return;}
  await mutate('/api/profile',preferenceDraft);
  $('onboarding').close();
  if(preferenceDraft.setup==='assisted') openSetup();
  await say(t('Your preferences are saved.','உங்கள் விருப்பங்கள் சேமிக்கப்பட்டன.'));
}
$('profile').onsubmit=event=>{event.preventDefault();run(nextPreference);};
$('profile-back').onclick=()=>run(async()=>{profileStep--;paintProfile();await speakProfile();});
$('profile-listen').onclick=()=>run(speakProfile);
$('profile-close').onclick=()=>$('onboarding').close();
function openSetup(){
  $('setup').open=true;
  $('close-support').focus();
}
$('close-support').onclick=()=>{$('setup').open=false;$('patient-stage').focus();};
function go(next){
  screen=next;practice=null;pending=null;guidance=0;renderPatient();
  $('patient-stage').focus({preventScroll:true});
}
function clock(time){
  const [hours,minutes]=time.split(':').map(Number);
  const face=node('span',undefined,'clock-face');
  face.setAttribute('aria-hidden','true');
  face.style.setProperty('--hour',(hours%12*30+minutes/2)+'deg');
  face.style.setProperty('--minute',(minutes*6)+'deg');
  face.append(node('i'),node('b'));
  const group=node('span',undefined,'time-symbol');
  group.append(node('span',hours>=6&&hours<18?'☀':'☾'),face);
  group.setAttribute('role','img');group.setAttribute('aria-label',time);
  return group;
}
function quantities(count,unit){
  const group=node('span',undefined,'quantity');
  group.setAttribute('role','img');
  group.setAttribute('aria-label',count+' '+t(unit,unit==='tablet'?'மாத்திரை':'காப்ஸ்யூல்'));
  for(let i=0;i<count;i++){
    const pill=node('i',undefined,'pill-shape '+unit);
    pill.setAttribute('aria-hidden','true');
    pill.style.setProperty('--delay',i*110+'ms');
    group.append(pill);
  }
  return group;
}
function mealSymbol(row){
  return row.meal?{before:'◀🍽',with:'●🍽',after:'🍽▶'}[row.meal]:'◖))';
}
function packageArt(index){
  const row=state.plan.rows[index],mapping=state.mapping[index];
  const art=node('div',undefined,'package-art');
  if(mapping?.photo){
    const img=node('img');img.src=mapping.photo;img.alt=t('Registered package for ','பதிவு செய்த பொதி: ')+row.name;art.append(img);
  }else{
    const box=node('span',symbols[index],'mock-box');
    box.setAttribute('role','img');box.setAttribute('aria-label',row.name+' · '+marked(index));
    art.append(box);
  }
  return art;
}
function patientButton(icon,label,action,style){
  const control=glyph(icon,label,action);
  control.className='patient-button'+(style?' '+style:'');
  return control;
}
function mismatch(){
  navigator.vibrate?.([110,70,110]);
  return say(t('The package does not match. Keep it separate and ask for help.','மருந்துப் பொதி பொருந்தவில்லை. தனியாக வைத்து உதவி கேளுங்கள்.'));
}
function captureInput(index,asAnswer){
  const file=node('input');
  file.type='file';file.accept='image/jpeg,image/png,image/webp';file.setAttribute('capture','environment');file.hidden=true;
  file.onchange=()=>{
    const picked=file.files[0];
    if(!picked) return;
    run(async()=>{
      const body={image:await uploadImage(picked),barcode:await readBarcode(picked)};
      if(!asAnswer) return scan(index,body);
      const {scan:match}=await api('/api/package',{version:version(),index,...body});
      if(!match.match){await mismatch();return answer('', 'capture-failed');}
      return answer(state.plan.rows[index].name);
    });
  };
  const camera=patientButton('▣',t('Photograph medicine package','மருந்துப் பொதியைப் படம் எடுங்கள்'),()=>file.click());
  camera.id='patient-camera';
  return [file,camera];
}
function visualChoices(row,dimension,index){
  const group=node('div',undefined,'patient-choices');
  if(dimension==='medicine'){
    state.plan.rows.forEach((entry,i)=>group.append(patientButton(symbols[i],entry.name+' · '+marked(i),()=>answer(entry.name))));
    group.append(...captureInput(index,true));
  }
  if(dimension==='amount'){
    const counts=[...new Set([Math.max(1,row.count-1),row.count,Math.min(20,row.count+1),row.count===1?3:1])].sort((a,b)=>a-b);
    counts.forEach(count=>{
      const option=patientButton('',String(count),()=>answer(String(count)));
      option.children[0].replaceChildren(quantities(count,row.unit));group.append(option);
    });
  }
  if(dimension==='time'){
    const times=[row.times,row.times.map(time=>String((Number(time.slice(0,2))+6)%24).padStart(2,'0')+time.slice(2)).sort()];
    if(times[0].join()===times[1].join()) times[1]=row.times.map(time=>String((Number(time.slice(0,2))+1)%24).padStart(2,'0')+time.slice(2)).sort();
    if(index%2===0) times.reverse();
    for(const option of times){
      const choice=patientButton('',option.join(', '),()=>answer(option.join(', ')));
      choice.children[0].append(...option.map(clock));group.append(choice);
    }
  }
  if(dimension==='administration'&&row.meal&&!row.administration){
    for(const meal of ['before','with','after']){
      group.append(patientButton(mealSymbol({meal}),administrationText({meal},lang),()=>answer(administrationText({meal},lang))));
    }
  }
  return group;
}
function chooseDose(event){
  selected=event.index;
  screen='medicine';guidance=0;renderPatient();
  return say(t('Review the verified preparation. Report the dose only if you already took it. ','சரிபார்க்கப்பட்ட வழிமுறையைக் கேளுங்கள். எடுத்து முடித்திருந்தால் மட்டும் பதிவு செய்யுங்கள். ')+guide(selected));
}
function renderGuide(){
  const root=$('patient');
  const focus=document.activeElement?.dataset.patientKey;
  applyProfile(state.profile);
  root.replaceChildren();
  const bar=node('nav',undefined,'patient-bar');
  bar.setAttribute('aria-label',t('Patient controls','மருந்து கட்டுப்பாடுகள்'));
  const start=patientButton(agent?'■':'🎙',agent?t('End voice session','குரல் அமர்வை முடி'):t('Talk to DoseBridge','டோஸ்பிரிட்ஜுடன் பேசுங்கள்'),voiceControl,'patient-primary');
  start.id='patient-mic';start.dataset.patientKey='mic';
  const home=patientButton('⌂',t('Home','முகப்பு'),()=>go('home'));
  home.dataset.patientKey='home';
  const repeat=patientButton('↺',t('Repeat last guidance','மீண்டும் கேளுங்கள்'),()=>lastSpeech?say(lastSpeech):hear());
  const slower=patientButton('◷',t('Slower speech','மெதுவாகப் பேசு'),()=>{slow=!slow;slower.setAttribute('aria-pressed',String(slow));return lastSpeech?say(lastSpeech):hear();});
  slower.setAttribute('aria-pressed',String(slow));
  const interrupt=patientButton('◼',t('Interrupt speech','பேச்சை நிறுத்து'),stopSpeaking);
  // Interruption must remain responsive during a pending provider request.
  interrupt.onclick=stopSpeaking;
  bar.append(home,start,repeat,slower,interrupt,patientButton('⚙',t('Accessibility setup','அணுகல் அமைப்பு'),openProfile),
    patientButton('＋',t('Prescription and caregiver setup','மருந்துச் சீட்டு மற்றும் உதவியாளர் அமைப்பு'),openSetup));
  root.append(bar);
  const stage=node('div',undefined,'patient-stage');stage.id='patient-stage';stage.tabIndex=-1;
  const title=node('h1',t('Medicine routine','மருந்து அட்டவணை'),'sr');
  const visual=node('div',undefined,'patient-visual');
  const actions=node('div',undefined,'patient-actions');
  stage.append(title,visual,actions);root.append(stage);
  const current=state.plan?.rows[selected];
  if(!current||screen==='home'){
    visual.append(node('div','✚','patient-home-art'));
    if(state.plan){
      for(const [index,row] of state.plan.rows.entries()){
        const card=patientButton(symbols[index],row.name+' · '+marked(index),()=>{
          selected=index;go('medicine');
          return state.mapping[index]?say(guide(index)):say(t('Photograph the package to begin.','தொடங்க மருந்துப் பொதியைப் படம் எடுங்கள்.'));
        });
        actions.append(card);
      }
      actions.append(patientButton('◷',t('Current and upcoming doses','இப்போதைய மற்றும் அடுத்த மருந்து நேரங்கள்'),()=>go('dose')),
        patientButton('▤',t('Medication report history','மருந்துப் பதிவு வரலாறு'),()=>go('history')));
    }else{
      actions.append(patientButton('⚙',t('Begin accessibility setup','அணுகல் அமைப்பைத் தொடங்கு'),openProfile),
        patientButton('＋',t('Prescription submission and review','மருந்துச் சீட்டு பதிவேற்றமும் சரிபார்ப்பும்'),openSetup));
    }
  }else if(screen==='mismatch'){
    visual.append(node('div','⚠','patient-home-art patient-alert'));
    actions.append(...captureInput(selected,false),patientButton('?',t('Get package help','மருந்துப் பொதி உதவி'),mismatch));
  }else if(screen==='practice'&&practice){
    const dimension=dimensionsFor(current)[practice.step];
    title.textContent=question(dimension);
    visual.append(node('div',{medicine:'◆',amount:'◉',time:'◷',administration:'🍽'}[dimension],'patient-home-art'));
    actions.append(visualChoices(current,dimension,selected),
      patientButton('?',t('Help with this question','இந்தக் கேள்விக்கு உதவி'),()=>answer('','needs-help')));
  }else if(screen==='dose'||screen==='history'){
    if(screen==='dose'&&pending?.at){
      visual.append(packageArt(pending.index),clock(clockValue(pending.at)));
      actions.append(patientButton('✓✓',t('Confirm already taken','எடுத்ததை உறுதி செய்'),()=>confirmIntake(pending),'patient-primary'),
        patientButton('×',t('Cancel dose report','பதிவை ரத்து செய்'),()=>go('dose')));
    }else{
      const events=screen==='history'?state.history:[...state.due.filter(e=>e.status==='unconfirmed'),...state.upcoming];
      if(!events.length) visual.append(node('div','◷','patient-home-art'));
      for(const event of events.slice(0,8)){
        if(screen==='history'){
          const line=event.name+' · '+new Date(event.at-event.offset*60000).toISOString().slice(0,16).replace('T',' ');
          const tile=patientButton('✓',line,()=>say(line+' '+t('Reported taken.','எடுத்ததாகப் பதிவு.')));
          tile.append(clock(clockValue(event.at,event.offset)));
          visual.append(tile);continue;
        }
        const now=event.at<=Date.now(),mapped=Boolean(state.mapping[event.index]);
        const tile=patientButton(now&&screen==='history'?'✓':symbols[event.index],doseLabel(event),
          ()=>mapped?chooseDose(event):say(t('Match the package first.','முதலில் பொதியைப் பொருத்துங்கள்.')));
        tile.append(clock(clockValue(event.at)));
        visual.append(tile);
        if(now&&mapped&&screen==='dose'){
          const confirmation=patientButton('✓',t('Report taken for ','எடுத்ததாகப் பதிவு செய்: ')+doseLabel(event),()=>askIntake(event));
          visual.append(confirmation);
        }
      }
    }
  }else {
    title.textContent=current.name;
    const mapped=Boolean(state.mapping[selected]);
    const guided=mapped&&(state.assistance[selected]==='full'||state.profile?.numbers==='guided');
    if(!guided||guidance===0) visual.append(packageArt(selected));
    if(mapped&&(!guided||guidance===1)) visual.append(quantities(current.count,current.unit));
    if(mapped&&(!guided||guidance===2)) visual.append(...current.times.map(clock));
    if(mapped&&(current.meal||current.administration)&&(!guided||guidance===3)){
      const food=node('span',mealSymbol(current),'meal-symbol');
      food.setAttribute('role','img');food.setAttribute('aria-label',administrationText(current,lang));visual.append(food);
    }
    if(pending?.match) actions.append(patientButton('✓',t('Confirm raised marker attached','மேடான அடையாளம் ஒட்டியதை உறுதி செய்'),()=>map(pending),'patient-primary'),
      patientButton(symbols[selected],t('Register visual marker','பட அடையாளத்தைப் பதிவு செய்'),()=>map(pending,false)));
    if(!mapped){
      actions.append(...captureInput(selected,false));
      if(state.demo) actions.append(patientButton('▤',t('Use matching fictional example package','மாதிரி மருந்துப் பொதியைப் பயன்படுத்து'),()=>scan(selected,{fixture:current.name})));
    }else{
      if(guided){
        const steps=dimensionsFor(current);
        actions.append(patientButton('→',t('Next preparation step','அடுத்த படி'),()=>{
          guidance=(guidance+1)%steps.length;renderPatient();
          return say(routine(current,selected,lang,steps[guidance]));
        },'patient-primary'));
      }
      actions.append(patientButton('◖))',t('Hear verified instructions','வழிமுறைகளைக் கேளுங்கள்'),()=>say(guide(selected))),
        patientButton('↻',t('Practice without taking medicine','மருந்து எடுக்காமல் பயிற்சி'),()=>startPractice(selected)),
        patientButton('?',t('Get guidance','வழிகாட்டல் பெறுங்கள்'),async()=>{guidance=0;renderPatient();await say(guide(selected));}));
    }
  }
  if(focus) root.querySelector('[data-patient-key="'+focus+'"]')?.focus({preventScroll:true});
}
function clockValue(timestamp,offset=state.plan?.offset||0){
  const local=new Date(timestamp-offset*60000);
  return String(local.getUTCHours()).padStart(2,'0')+':'+String(local.getUTCMinutes()).padStart(2,'0');
}
async function agentAction(parameters){
  const key=parameters?.action;
  if(handledTurn===agentTurn||!agentTurn) return {ok:false,message:'Wait for the patient to speak.'};
  handledTurn=agentTurn;
  const utterance=transcript.trim().toLowerCase().replace(/[.!?。]+$/u,'');
  const index=state.plan?.rows.findIndex((row,i)=>[row.name.toLowerCase(),marks[i],markTa[i]].includes(String(parameters?.medicine||'').toLowerCase()));
  if(key==='routine'){await hear();return {ok:true};}
  if(key==='repeat'){if(lastSpeech) await say(lastSpeech);return {ok:true};}
  if(key==='slow'){slow=true;if(lastSpeech) await say(lastSpeech);return {ok:true};}
  if(key==='practice'&&index>=0){await startPractice(index);return {ok:true};}
  if(key==='scan'&&index>=0){selected=index;go('medicine');$('patient-camera')?.focus();await say(t('Use the focused camera button.','கேமரா பொத்தானைப் பயன்படுத்துங்கள்.'));return {ok:true};}
  if(key==='answer'&&practice){await answer(transcript);return {ok:true};}
  if(key==='dose'){const event=dueItem();if(event){await askIntake(event);return {ok:true};}}
  if(key==='confirm'&&pending?.at&&['confirm','உறுதி'].includes(utterance)){await confirmIntake(pending);return {ok:true};}
  if(key==='attach'&&pending?.match&&['attached','ஒட்டிவிட்டேன்'].includes(utterance)){await map(pending);return {ok:true};}
  if(key==='help'){if(practice) await answer('','needs-help');else await say(lastSpeech||help());return {ok:true};}
  if(key==='human'){
    await mutate('/api/assistance',{reason:'medical-question'});
    await say(t('Ask your caregiver or healthcare professional for help.','உதவியாளரிடமோ மருத்துவ நிபுணரிடமோ உதவி கேளுங்கள்.'));
    return {ok:true};
  }
  if(key==='home'||key==='cancel'){go('home');return {ok:true};}
  if(key==='history'||key==='upcoming'){go(key==='history'?'history':'dose');return {ok:true};}
  if(key==='setup'){openSetup();return {ok:true};}
  if(key==='preferences'){await openProfile();return {ok:true};}
  return {ok:false,message:'Ask the patient which medicine or direct them to the on-screen control. A dose requires the separate word confirm or உறுதி after the prompt.'};
}
async function voiceControl(){
  ready=true;
  if(agent){agent.close();agent=null;renderPatient();return;}
  if(state.providers.agent){
    if(agentStarting) return;
    agentStarting=true;agentTurn=0;handledTurn=0;
    try{
      status(t('Connecting…','இணைக்கப்படுகிறது…'));
      agent=await connectAgent({api,lang,onState:connected=>{
        if(!connected) agent=null;
        status(connected?t('Voice session active','குரல் அமர்வு இயங்குகிறது'):t('Voice session ended','குரல் அமர்வு முடிந்தது'));
        renderPatient();
        if(connected) void say(help()).catch(error=>status(error.message));
      },onTool:async parameters=>{
        try{
          const result=await agentAction(parameters);
          if(!result.ok) await say(t('Please try again or use a screen control.','மீண்டும் முயலுங்கள் அல்லது திரைப் பொத்தானைப் பயன்படுத்துங்கள்.'));
          return result;
        }catch(error){status(error.message);return {ok:false,message:'Action unavailable.'};}
      },onTranscript:value=>{transcript=value;agentTurn++;stopSpeaking();},onInterrupt:stopSpeaking,
      onError:error=>status(error.message)});
      renderPatient();
    }finally{agentStarting=false;}
    return;
  }
  try{
    const value=await listen(lang,state.providers.voice,api,()=>status(t('Listening…','கேட்கிறது…')));
    await dispatch(value);
  }catch(error){if(practice) await answer('','no-speech');else throw error;}
}
function renderPatient(){
  renderGuide();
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
    file.onchange=()=>{const photo=file.files[0];if(photo) run(async()=>scan(i,{image:await uploadImage(photo),barcode:await readBarcode(photo)}));};
    const camera=button('▣',tr('Scan package','பொதியைப் படம் எடு'),()=>file.click());
    camera.id='scan-'+i;
    file.tabIndex=-1;
    actions.append(camera,file);
    if(state.demo&&!state.mapping[i]) actions.append(button('▤','Mock package',()=>scan(i,{fixture:row.name})));
    if(pending?.match&&pending.index===i) actions.append(button('✓',tr('Marker attached','அடையாளம் ஒட்டப்பட்டது'),()=>map(pending)));
    if(state.mapping[i]){
      actions.append(button('◖))',tr('Listen','கேளுங்கள்')+' '+row.name,()=>say(guide(i))),
        button('↻',tr('Practice','பயிற்சி')+' '+row.name,()=>startPractice(i)));
      const latest=dimensionsFor(row).map(d=>state.attempts.findLast(a=>a.index===i&&a.dimension===d));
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
  if(state.account?.hosted){
    $('account-form').hidden=true;
    $('account-logout').hidden=false;
    $('grant-form').hidden=state.account.role!=='patient';
    $('account-state').textContent='Signed in as '+state.account.role+' · Account ID '+state.account.id;
    const source=$('acquire').elements.source;
    source.value=state.account.role==='reviewer'?'professional':state.account.role;
  }
  const {attempts,passed,reported,escalations}=state.metrics;
  $('results').replaceChildren(node('p',passed+' of '+attempts+' rehearsal answers passed · '+reported+' doses reported · '+escalations+' caregiver alerts'));
  const latest=state.attempts.at(-1);
  if(latest) $('results').append(node('p','Latest assessment: '+latest.provider+
    (latest.degraded?' (provider unavailable; rules fallback)':'')+' · '+latest.barrier+' · '+latest.recovery));
  for(const notice of state.notices.filter(n=>['escalation','assistance'].includes(n.kind)).slice(-10).reverse()){
    $('results').append(node('p',new Date(notice.event?.at||notice.createdAt).toLocaleString()+' · '+(notice.recipient||'Help requested')+' · '+(notice.sentAt?'Delivered to relay':'In-app alert')));
  }
}
function labeled(text,input){const label=node('label',text);label.append(input);return label;}
function renderReview(){
  const root=$('review');root.replaceChildren();
  const draft=state.draft;
  if(!draft) return;
  const form=node('form');form.className='review-form';
  form.append(node('h2','Review against source'),node('p','Submitted by '+draft.source+' · '+draft.provider));
  if(state.plan){
    const prior=node('details');
    prior.append(node('summary','Compare with current approved instructions'));
    for(const [index,row] of state.plan.rows.entries()) prior.append(node('p',routine(row,index,'en')));
    form.append(prior);
  }
  if(draft.original.document){
    const link=node('a','Open original PDF');
    link.href=URL.createObjectURL(new Blob([Uint8Array.from(atob(draft.original.document.data),c=>c.charCodeAt(0))],{type:'application/pdf'}));
    link.target='_blank';link.rel='noopener';form.append(link);
  }else if(draft.original.image){
    const img=node('img');img.className='original';img.alt='Original fictional prescription';
    img.src='data:'+draft.original.image.mimeType+';base64,'+draft.original.image.data; form.append(img);
  } else form.append(node('p',draft.original.text));
  for(const issue of draft.issues) form.append(node('p',issue,'status'));
  const rows=[];
  function addRow(values={}){
    const group=node('div',undefined,'review-row');
    const fields={};
    for(const [key,label] of Object.entries({name:'Name',count:'Dose count',unit:'Unit (tablet or capsule)',times:'Times (comma-separated)',days:'Days',
      strength:'Strength as written',frequency:'Frequency as written',route:'Route as written',
      meal:'Meal (before, with or after)',english:'Other administration instructions in English',tamil:'Other administration instructions in Tamil'})){
      const input=node('input');input.required=['name','count','unit','times','days'].includes(key);
      const value=key==='english'?values.administration?.en:key==='tamil'?values.administration?.ta:values[key];
      input.value=Array.isArray(value)?value.join(', '):value??'';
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
  const key=node('input');key.type='password';key.autocomplete='off';key.hidden=Boolean(state.account?.hosted);
  const attestation=node('input');attestation.type='checkbox';attestation.required=true;
  const check=node('label',undefined,'check');
  check.append(attestation,document.createTextNode('I checked every medicine, dose, time and duration against this source.'));
  const restart=node('input');restart.type='checkbox';
  const restartLabel=node('label',undefined,'check');
  restartLabel.append(restart,document.createTextNode('Start a renewed plan even if all medicine instructions match.'));
  form.append(labeled('Reviewer name',reviewer),labeled('Verified start date (local time)',startDate));
  if(!state.account?.hosted) form.append(labeled('Reviewer key',key));
  if(state.plan) form.append(restartLabel);
  form.append(check,node('button','Approve verified plan'));
  form.onsubmit=event=>{
    event.preventDefault();
    run(async()=>{
      const verified=rows.map(({name,count,unit,times,days,meal,english,tamil,strength,frequency,route})=>({name:name.value,count:Number(count.value),unit:unit.value.trim(),times:times.value.split(',').map(t=>t.trim()),days:Number(days.value),
        strength:strength.value,frequency:frequency.value,route:route.value,
        meal:meal.value.trim(),...(english.value||tamil.value?{administration:{en:english.value,ta:tamil.value}}:{})}));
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
  if(photo&&!fixture) Object.assign(body,await uploadPrescription(photo));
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
$('account-form').onsubmit=async event=>{
  event.preventDefault();
  const form=new FormData(event.currentTarget);
  try{await api('/api/login',Object.fromEntries(form));location.reload();}
  catch(error){$('account-state').textContent=error.message;}
};
$('grant-form').onsubmit=event=>{
  event.preventDefault();
  const form=new FormData(event.currentTarget);
  run(async()=>{
    await mutate('/api/grant',{userId:form.get('userId').trim(),role:form.get('role'),allow:form.get('allow')==='yes'});
    $('account-state').textContent='Delegated access updated.';
  });
};
$('account-logout').onclick=async()=>{await api('/api/logout',{});location.reload();};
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
  const initial=await api('/api/state');
  if(initial.profile?.lang){
    lang=initial.profile.lang;
    $('lang').value=lang;
    document.documentElement.lang=lang;
  }
  update(initial);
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
    const alert=state.notices.findLast(n=>n.event&&n.kind!=='escalation'&&!seen.has(n.id)&&state.due.some(e=>e.id===n.event.id&&e.status==='unconfirmed'));
    if(alert&&ready){
      navigator.vibrate?.(state.profile?.hearing==='limited'?[160,70,160]:120);
      state.notices.filter(n=>n.event?.id===alert.event.id).forEach(n=>seen.add(n.id));
      await say((alert.kind.startsWith('followup')?tr('A scheduled dose is still unconfirmed. ','மருந்து எடுத்த பதிவு இன்னும் இல்லை. '):
        tr('It is time to check your scheduled dose. ','மருந்து நேரத்தைச் சரிபாருங்கள். '))+doseLabel(alert.event));
    }
  }),15000);
} catch(error){
  status(error.message);
  try{
    if((await api('/api/config')).hosted){
      $('setup').open=true;
      $('account-form').hidden=false;
      $('account-state').textContent=error.message;
      $('account-logout').hidden=false;
      $('account-form').elements.email.focus();
    }
  }catch{ /* The original error remains in the status region. */ }
}
