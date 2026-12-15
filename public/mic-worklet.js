class DoseBridgeMic extends AudioWorkletProcessor {
  buffer=new Int16Array(1600);
  cursor=0;
  process(inputs) {
    for(const sample of inputs[0]?.[0]||[]){
      const value=Math.max(-1,Math.min(1,sample));
      this.buffer[this.cursor++]=value<0?value*32768:value*32767;
      if(this.cursor===this.buffer.length){
        this.port.postMessage(this.buffer.buffer,[this.buffer.buffer]);
        this.buffer=new Int16Array(1600);
        this.cursor=0;
      }
    }
    return true;
  }
}
registerProcessor('dosebridge-mic',DoseBridgeMic);
