import {rubric} from './adaptive.mjs';
const eleven = 'https://api.elevenlabs.io/v1';
export const enabled = {
  gemini: Boolean(process.env.GEMINI_API_KEY),
  adaption: Boolean(process.env.ADAPTION_API_KEY||process.env.TRAINED_MODEL_URL),
  agent: Boolean(process.env.ELEVENLABS_API_KEY && process.env.ELEVENLABS_AGENT_ID),
  voice: Boolean(process.env.ELEVENLABS_API_KEY && process.env.ELEVENLABS_VOICE_ID)
};
async function call(url, headers, body, method = 'POST') {
  const response = await fetch(url,{method,headers:{'Content-Type':'application/json',...headers},
    body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(30000)});
  if (!response.ok) throw Object.assign(Error('Provider request failed ('+response.status+').'),{status:502});
  return response;
}
function parse(text) {
  return JSON.parse(text.trim().replace(/^\x60{3}(?:json)?\s*|\s*\x60{3}$/gi,''));
}
export async function gemini(prompt, input, schema) {
  const parts = [{text:prompt}];
  if (input.image||input.document) parts.push({inlineData:input.image||input.document});
  else parts.push({text:input.text});
  const defaultModel='gemini-flash-lite-latest';
  const model = process.env.GEMINI_MODEL || defaultModel;
  const generate = id => call('https://generativelanguage.googleapis.com/v1beta/models/'+encodeURIComponent(id)+':generateContent',
    {'x-goog-api-key':process.env.GEMINI_API_KEY},{contents:[{parts}],generationConfig:{responseMimeType:'application/json',responseJsonSchema:schema}});
  const response=await generate(model).catch(error=>{
    if(model==='gemini-2.5-flash' && error.status===502 && error.message==='Provider request failed (404).') return generate(defaultModel);
    if(model===defaultModel && error.message==='Provider request failed (503).') return generate('gemini-3.1-flash-lite');
    throw error;
  });
  const data = await response.json();
  return parse(data.candidates[0].content.parts.map(part=>part.text||'').join(''));
}
export async function assess(context) {
  if(process.env.TRAINED_MODEL_URL){
    const response=await call(process.env.TRAINED_MODEL_URL,
      process.env.TRAINED_MODEL_KEY?{Authorization:'Bearer '+process.env.TRAINED_MODEL_KEY}:{},{
        model:process.env.TRAINED_MODEL_NAME||'dosebridge',
        temperature:0,max_tokens:240,response_format:{type:'json_object'},
        messages:[{role:'system',content:rubric},{role:'user',content:JSON.stringify(context)}]
      });
    const data=await response.json();
    return parse(data.choices[0].message.content);
  }
  const response = await call('https://api.prod.adaptionlabs.ai/api/v1/responses',
    {Authorization:'Bearer '+process.env.ADAPTION_API_KEY},{
      model:process.env.ADAPTION_MODEL || 'gemma-4-26b-a4b-it', store:false, tools:[],
      instructions:rubric+' Prefer count for a wrong quantity, scan for a wrong marker, and pictograms for a wrong time.',input:JSON.stringify(context),max_output_tokens:1024
    });
  const data = await response.json();
  return parse(data.output.filter(item=>item.type==='message').flatMap(item=>item.content)
    .filter(part=>part.type==='output_text').map(part=>part.text).join(''));
}
export function adaptiveSource(){
  if(process.env.TRAINED_MODEL_URL) return 'adaption-checkpoint';
  if(process.env.ADAPTION_API_KEY) return 'adaption';
  return 'rules';
}
export async function outboundReminder(phone,lang){
  const result=await call(eleven+'/convai/twilio/outbound-call',{'xi-api-key':process.env.ELEVENLABS_API_KEY},{
    agent_id:process.env.ELEVENLABS_REMINDER_AGENT_ID,
    agent_phone_number_id:process.env.ELEVENLABS_PHONE_NUMBER_ID,
    to_number:phone,
    conversation_initiation_client_data:{dynamic_variables:{language:lang}}
  });
  return result.json();
}
export async function token() {
  return (await call(eleven+'/single-use-token/realtime_scribe?max_session_duration_seconds=120',
    {'xi-api-key':process.env.ELEVENLABS_API_KEY})).json();
}
export async function agentSession() {
  const query=new URLSearchParams({agent_id:process.env.ELEVENLABS_AGENT_ID});
  return (await call(eleven+'/convai/conversation/get-signed-url?'+query,
    {'xi-api-key':process.env.ELEVENLABS_API_KEY},undefined,'GET')).json();
}
export async function speech(text, lang, speed=1) {
  const model = process.env.ELEVENLABS_TTS_MODEL || 'eleven_v3';
  return call(eleven+'/text-to-speech/'+encodeURIComponent(process.env.ELEVENLABS_VOICE_ID)+'?output_format=mp3_44100_128',
    {'xi-api-key':process.env.ELEVENLABS_API_KEY},{text, language_code:lang,model_id:model,voice_settings:{speed}});
}
