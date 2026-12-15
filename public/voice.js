let activeAudio;
let sequence=0;
export function stopSpeaking(){
  sequence++;
  activeAudio?.pause();
  window.speechSynthesis?.cancel();
}
export async function speak(text,lang,live,api,slow=false) {
  const current=++sequence;
  activeAudio?.pause();
  window.speechSynthesis?.cancel();
  if(live){
    try{
      const response=await api('/api/speak',{text,lang,slow},true);
      const blob=await response.blob();
      if(current!==sequence) return;
      const url=URL.createObjectURL(blob);
      const audio=new Audio(url);
      activeAudio=audio;
      try {await audio.play();} catch(error){URL.revokeObjectURL(url);throw error;}
      audio.addEventListener('ended',()=>URL.revokeObjectURL(url),{once:true});
      audio.addEventListener('pause',()=>URL.revokeObjectURL(url),{once:true});
      return 'elevenlabs';
    }catch(error){
      if(current!==sequence) return;
      if(!('speechSynthesis' in window)) throw error;
    }
  }
  if(!('speechSynthesis' in window)) throw Error('Speech playback is unavailable in this browser.');
  const utterance=new SpeechSynthesisUtterance(text);
  utterance.lang=lang==='ta'?'ta-IN':'en-IN';
  utterance.rate=slow?.7:.92;
  speechSynthesis.speak(utterance);
  return 'browser';
}
export async function listen(lang,live,api,onReady) {
  activeAudio?.pause();
  window.speechSynthesis?.cancel();
  if(!live){
    const Recognition=window.SpeechRecognition||window.webkitSpeechRecognition;
    if(!Recognition) throw Error('This browser needs ElevenLabs for voice input.');
    return new Promise((resolve,reject)=>{
      const recognition=new Recognition();
      recognition.lang=lang==='ta'?'ta-IN':'en-IN';
      recognition.onstart=onReady;
      recognition.onresult=event=>resolve(event.results[0][0].transcript);
      recognition.onerror=event=>reject(Error('Voice input: '+event.error));
      recognition.onend=()=>reject(Error('No speech detected. Try again.'));
      recognition.start();
    });
  }
  const context=new AudioContext({sampleRate:16000});
  let stream,socket,processor,timeout;
  try {
    await context.resume();
    stream=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true,noiseSuppression:true}});
    await context.audioWorklet.addModule('/mic-worklet.js');
    const {token}=await api('/api/listen',{});
    const query=new URLSearchParams({model_id:'scribe_v2_realtime',audio_format:'pcm_16000',
      token,language_code:lang,commit_strategy:'vad',vad_silence_threshold_secs:'1.2'});
    socket=new WebSocket('wss://api.elevenlabs.io/v1/speech-to-text/realtime?'+query);
    return await new Promise((resolve,reject)=>{
      timeout=setTimeout(()=>reject(Error('No speech detected. Try again.')),25000);
      socket.onerror=()=>reject(Error('Could not connect to ElevenLabs.'));
      socket.onclose=()=>reject(Error('The voice connection closed.'));
      socket.onmessage=event=>{
        const data=JSON.parse(event.data);
        if(data.message_type==='session_started'){
          processor=new AudioWorkletNode(context,'dosebridge-mic');
          processor.port.onmessage=message=>{
            if(socket.readyState!==WebSocket.OPEN) return;
            const bytes=new Uint8Array(message.data);
            let binary='';
            for(const byte of bytes) binary+=String.fromCharCode(byte);
            socket.send(JSON.stringify({message_type:'input_audio_chunk',audio_base_64:btoa(binary),sample_rate:16000}));
          };
          context.createMediaStreamSource(stream).connect(processor);
          processor.connect(context.destination);
          onReady();
        }
        if(data.message_type==='committed_transcript'&&data.text?.trim()) resolve(data.text);
        if(data.error) reject(Error('ElevenLabs voice input failed.'));
      };
    });
  } finally {
    clearTimeout(timeout);
    socket?.close();
    processor?.disconnect();
    stream?.getTracks().forEach(track=>track.stop());
    await context.close();
  }
}
