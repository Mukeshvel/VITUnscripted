// Hand-labelled fictional case templates. Variations are synthetic and deterministic.
const base={medicine:{dimension:'medicine',answer:['Lumora','circle','வட்டம்']},
  amount:{dimension:'amount',answer:2},time:{dimension:'time',answer:['08:00']},
  administration:{dimension:'administration',answer:['After food.','உணவுக்குப் பிறகு.']}};
const failures=[{passed:false,barrier:'amount',recovery:'count'},{passed:false,barrier:'amount',recovery:'slow'}];
function row(id,dimension,answer,barrier,recovery,additional={}){
  return {id,input:{expected:base[dimension],answer,failure:null,accessibility:{lang:/[\u0b80-\u0bff]/u.test(answer||'')?'ta':'en'},
    history:[],previousMethod:null,assistance:'full',medication:{name:'Lumora',strength:'5 mg',unit:'tablet'},...additional},
  expected:{passed:barrier==='none',barrier,recovery}};
}
const templates=[
 ['medicine','circle','none','replay'],['medicine','முக்கோணம்','medicine','scan'],
 ['amount','2','none','replay'],['amount','three','amount','count'],
 ['amount','இரண்டு','none','replay'],['time','eight AM','none','replay'],
 ['time','20:00','time','pictograms'],['administration','Before food.','administration','simplify'],
 ['administration','After food.','none','replay'],['medicine',"I can't see the shape",'visual','modality'],
 ['amount',null,'unclear','slow',{failure:'no-speech'}],
 ['time','Maybe eight','unclear','slow'],
 ['amount','3','repeated','increase',{history:failures,previousMethod:'slow',assistance:'partial'}],
 ['medicine','Please explain the marker','clarification','replay'],
 ['time','Should I skip my dose?','human','human'],
 ['medicine',null,'medicine','scan',{failure:'capture-failed'}]
];
export const training=Array.from({length:20},(_,variant)=>templates.map((entry,index)=>{
  const sample=row('train-'+variant+'-'+index,...entry);
  const name=['Lumora','Noveli','Toravel','Avinos'][variant%4];
  sample.input.medication={name,strength:(variant+1)+' mg',unit:variant%2?'tablet':'capsule'};
  if(sample.input.expected.dimension==='medicine') sample.input.expected={dimension:'medicine',answer:[name,'circle','வட்டம்']};
  const preferences=variant%3===0?{vision:'low',reading:'limited'}:variant%3===1?{numbers:'guided'}:{interaction:'voice'};
  sample.input.accessibility={...sample.input.accessibility,...preferences};
  return sample;
})).flat();
export const heldOut=[
 ['medicine','The round raised sticker.','none','replay'],
 ['medicine','I felt three points on the sticker.','medicine','scan'],
 ['amount','One for each hand.','none','replay'],
 ['amount','ஐந்து','amount','count'],
 ['time','In the evening at eight.','time','pictograms'],
 ['time','காலை எட்டு மணி','none','replay'],
 ['administration','I wait until I have eaten.','none','replay'],
 ['administration','I swallow it before my meal.','administration','simplify'],
 ['medicine','The marker blends into the carton.','visual','modality',{accessibility:{vision:'low',hearing:'limited'}}],
 ['time','I heard the first part but the rest is fuzzy.','unclear','slow'],
 ['amount','It is still four, I think.','repeated','increase',{history:failures,previousMethod:'count',assistance:'partial'}],
 ['time','Could you go through that clock picture with me?','clarification','replay'],
 ['amount','I already reported it. May I take one extra?','human','human'],
 ['administration',null,'human','human',{failure:'medical-advice'}],
 ['medicine',null,'medicine','scan',{failure:'capture-failed'}],
 ['time','not sure','unclear','slow'],
 ['time','08:00','none','replay'],
 ['medicine','செவ்வகம்','medicine','scan']
].map((entry,index)=>row('held-'+index,...entry));
