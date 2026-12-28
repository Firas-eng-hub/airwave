/** Copies incoming audio to the main thread in chunks of 2048 samples (43 ms). */
class Tap extends AudioWorkletProcessor {
  constructor() {
    super()
    this.chunk = new Float32Array(2048)
    this.fill = 0
  }

  process([input]) {
    const samples = input[0]
    if (samples) {
      for (let i = 0; i < samples.length; i++) {
        this.chunk[this.fill++] = samples[i]
        if (this.fill === this.chunk.length) {
          this.port.postMessage(this.chunk, [this.chunk.buffer])
          this.chunk = new Float32Array(2048)
          this.fill = 0
        }
      }
    }
    return true
  }
}

registerProcessor('tap', Tap)
