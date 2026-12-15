export const fixture = (changed = false) => [
  {name:'Lumora', count:changed?2:1, unit:'tablet', times:['08:00'], days:5},
  {name:'Noveli', count:1, unit:'capsule', times:['20:00'], days:5}
];
export const marks = ['circle','triangle','square','star','diamond','heart'];
export const markTa = ['வட்டம்','முக்கோணம்','சதுரம்','நட்சத்திரம்','வைரம்','இதயம்'];
export const pause = {reminder:0, followup:15, escalation:30, 'followup-2':60};
const numbers = ['zero','one','two','three','four','five','six','seven','eight','nine','ten','eleven','twelve'];
const tamilNumbers = ['பூஜ்ஜியம்','ஒன்று','இரண்டு','மூன்று','நான்கு','ஐந்து','ஆறு','ஏழு','எட்டு','ஒன்பது','பத்து','பதினொன்று','பன்னிரண்டு'];
export function fixtureAnswer(dimension, expected, answer) {
  const value=answer.trim().toLowerCase().replace(/[.!?。]+$/u,'');
  if(dimension==='medicine') return expected.some(name=>name.toLowerCase()===value);
  if(dimension==='amount') return [String(expected),numbers[expected],tamilNumbers[expected]].includes(value);
  const times=value.split(/\s*(?:,|\band\b)\s*/).map(item=>{
    const match=/^(\d{1,2}|[a-z]+)(?::([0-5]\d))?\s*([ap])\.?\s*m\.?$/.exec(item);
    if(!match) return item;
    const hour=/^\d+$/.test(match[1])?Number(match[1]):numbers.indexOf(match[1]);
    if(hour<1||hour>12) return item;
    return String(hour%12+(match[3]==='p'?12:0)).padStart(2,'0')+':'+(match[2]||'00');
  }).sort();
  return times.join(',')===expected.join(',');
}
export function validateRows(rows) {
  if (!Array.isArray(rows) || rows.length < 1 || rows.length > marks.length) throw Error('Enter one to six medicines.');
  const verified = rows.map(({name,count,unit,times,days,meal,administration,strength,route,frequency}) => {
    if (typeof name !== 'string' || !name.trim() || name.length > 70 ||
        !Number.isInteger(count) || count < 1 || count > 20 ||
        !['tablet','capsule'].includes(unit) || !Number.isInteger(days) || days < 1 || days > 365 ||
        !Array.isArray(times) || times.length < 1 || times.length > 8 ||
        times.some(t => typeof t !== 'string' || !/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(t)) ||
        new Set(times).size !== times.length) throw Error('Each medicine needs a name, whole dose, unit, distinct 24-hour times and duration.');
    if(meal!==undefined&&!['','before','with','after'].includes(meal)) throw Error('Choose a verified meal instruction.');
    if(administration!==undefined&&(!administration||typeof administration.en!=='string'||typeof administration.ta!=='string'||
      !administration.en.trim()||!administration.ta.trim()||administration.en.length>300||administration.ta.length>300)) {
      throw Error('Enter both verified language versions of the administration instruction.');
    }
    for(const value of [strength,route,frequency]){
      if(value!==undefined&&value!==null&&(typeof value!=='string'||value.length>100)) throw Error('Invalid strength, route or frequency.');
    }
    return {name:name.trim(),count,unit,times:[...times].sort(),days,
      ...(strength?.trim()?{strength:strength.trim()}:{}),...(route?.trim()?{route:route.trim()}:{}),
      ...(frequency?.trim()?{frequency:frequency.trim()}:{}),...(meal?{meal}:{}),
      ...(administration?{administration:{en:administration.en.trim(),ta:administration.ta.trim()}}:{})};
  });
  if (new Set(verified.map(r=>r.name.toLowerCase())).size !== verified.length) throw Error('Medicine names must be unique.');
  return verified.sort((a,b)=>a.name.localeCompare(b.name));
}
export function administrationText(row,lang) {
  const meal={before:['Before food.','உணவுக்கு முன்.'],with:['With food.','உணவுடன்.'],after:['After food.','உணவுக்குப் பிறகு.']};
  const route=row.route?((lang==='ta'?'மருந்து கொடுக்கும் வழி: ':'Route: ')+row.route+'.'):null;
  return [route,meal[row.meal]?.[lang==='ta'?1:0],row.administration?.[lang]].filter(Boolean).join(' ');
}
export const dimensionsFor = row => ['medicine','amount','time',...(row.meal||row.administration||row.route?['administration']:[])];
export function routine(row, index, lang, focus) {
  const ta = lang === 'ta';
  const name=[row.name,row.strength].filter(Boolean).join(' ');
  const parts = ta
    ? [name+' மருந்து. அடையாளம் '+markTa[index]+'.', row.count+' '+(row.unit==='tablet'?'மாத்திரை.':'காப்ஸ்யூல்.'), 'நேரம் '+row.times.map(t=>t.replace(':',' மணி ')+' நிமிடம்').join(', ')+'.', row.days+' நாட்கள்.']
    : [name+'. Find the '+marks[index]+' marker.', row.count+' '+row.unit+(row.count===1?'':'s')+'.', 'At '+row.times.join(' and ')+'.', 'For '+row.days+' days.'];
  if (focus === 'medicine') return parts[0];
  if (focus === 'amount') return parts[1];
  if (focus === 'time') return parts[2];
  const instruction=administrationText(row,lang);
  if(focus==='administration') return instruction;
  return [...parts,instruction].filter(Boolean).join(' ');
}
export function eventsFor(plan, now) {
  if (!plan) return [];
  const result = [];
  for (const [index,row] of plan.rows.entries()) {
    for (let day=0; day<row.days; day++) {
      for (const time of row.times) {
        const [hour,minute] = time.split(':').map(Number);
        const at = plan.start + (day*1440 + hour*60 + minute)*60000;
        if (at >= plan.approvedAt && at <= now) result.push({id:[plan.version,index,at].join('-'),index,at});
      }
    }
  }
  return result.sort((a,b)=>a.at-b.at);
}
