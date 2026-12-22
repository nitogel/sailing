// Mic capture: batches 480 mono samples (~10 ms) and posts them to the main thread.
class VoiceCapture extends AudioWorkletProcessor {
  constructor() { super(); this.b = new Float32Array(480); this.n = 0; }
  process(inputs) {
    const i = inputs[0] && inputs[0][0]; if (!i) return true;
    for (let k = 0; k < i.length; k++) {
      this.b[this.n++] = i[k];
      if (this.n === this.b.length) { this.port.postMessage(this.b.slice()); this.n = 0; }
    }
    return true;
  }
}
registerProcessor('voice-capture', VoiceCapture);
