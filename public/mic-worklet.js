class DoseBridgeMic extends AudioWorkletProcessor {
  buffer=new Int16Array(1600);
  cursor=0;
  phase=0;
  constructor(options){
    super();
    this.rate=options.processorOptions?.targetRate||16000;
  }
  process(inputs) {
    for(const sample of inputs[0]?.[0]||[]){
      this.phase+=this.rate;
      if(this.phase<sampleRate) continue;
      this.phase-=sampleRate;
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
