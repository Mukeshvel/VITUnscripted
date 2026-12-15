export async function connectAgent({api,lang,onState,onTool,onTranscript,onInterrupt,onError}) {
  const context=new AudioContext();
  let stream,socket,processor,startTimer,closed=false;
  function close(){
    if(closed) return;
    closed=true;
    clearTimeout(startTimer);
    socket?.close();
    processor?.disconnect();
    stream?.getTracks().forEach(track=>track.stop());
    void context.close();
    onState(false);
  }
  try{
    await context.resume();
    stream=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true,noiseSuppression:true}});
    await context.audioWorklet.addModule('/mic-worklet.js');
    const {signed_url}=await api('/api/agent',{});
    socket=new WebSocket(signed_url);
    const send=data=>{if(socket.readyState===WebSocket.OPEN) socket.send(JSON.stringify(data));};
    socket.onopen=()=>send({type:'conversation_initiation_client_data',
      conversation_config_override:{agent:{language:lang}}});
    startTimer=setTimeout(()=>{close();onError(Error('Voice agent connection timed out.'));},10000);
    socket.onmessage=async event=>{
      if(closed) return;
      try{
        const data=JSON.parse(event.data);
        if(data.type==='conversation_initiation_metadata'){
          clearTimeout(startTimer);
          const format=data.conversation_initiation_metadata_event;
          if(format.user_input_audio_format!=='pcm_16000'){
            throw Error('Configure the ElevenLabs agent for 16 kHz PCM input.');
          }
          processor=new AudioWorkletNode(context,'dosebridge-mic',{processorOptions:{targetRate:16000}});
          processor.port.onmessage=message=>{
            let chunk='';
            for(const byte of new Uint8Array(message.data)) chunk+=String.fromCharCode(byte);
            if(socket.bufferedAmount<128000) send({user_audio_chunk:btoa(chunk)});
          };
          context.createMediaStreamSource(stream).connect(processor);
          processor.connect(context.destination);
          onState(true);
        }
        if(data.type==='ping') send({type:'pong',event_id:data.ping_event.event_id});
        if(data.type==='interruption') onInterrupt();
        if(data.type==='user_transcript') onTranscript(data.user_transcription_event.user_transcript);
        // Patient playback comes from app-owned, verified templates via ElevenLabs TTS.
        if(data.type==='client_tool_call'){
          const tool=data.client_tool_call;
          let result;
          try{
            if(tool.tool_name!=='dosebridge_action') throw Error('Unknown tool');
            result=await onTool(tool.parameters);
          }catch(error){result={ok:false,message:error.message};}
          send({type:'client_tool_result',tool_call_id:tool.tool_call_id,result:JSON.stringify(result),is_error:result.ok===false});
        }
      }catch(error){close();onError(error);}
    };
    socket.onclose=()=>{if(!closed){close();onError(Error('Voice agent disconnected.'));}};
    socket.onerror=()=>{close();onError(Error('Could not connect to the voice agent.'));};
    return {close};
  } catch(error){close();throw error;}
}
