class PocketPCMProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const opts = options.processorOptions || {};
    this.bufferSize = opts.bufferSize || sampleRate * 60;
    this.minBufferSamples = opts.minBufferSamples || Math.floor(sampleRate * 0.35);
    this.targetBufferSamples = opts.targetBufferSamples || this.minBufferSamples * 2;
    // Separate, much shorter threshold for resuming after a mid-stream
    // underrun. minBufferSamples is a cold-start cushion (nothing has played
    // yet, so a bigger buffer is worth the wait); once already speaking, we
    // just want playback to pick back up as soon as anything is there rather
    // than re-waiting for the full cold-start amount again, which turned a
    // brief gap into a much longer audible stutter.
    this.resumeBufferSamples = opts.resumeBufferSamples || Math.floor(sampleRate * 0.02);
    this.ring = new Float32Array(this.bufferSize);
    this.readPos = 0;
    this.writePos = 0;
    this.buffered = 0;
    this.started = false;
    this.everStarted = false; // false only before the very first cold start of this stream
    this.streamEnded = false;
    this.underruns = 0;
    this.samplesPlayed = 0;
    this.reportCounter = 0;
    this.drainedReported = false;
    this.audioPort = null;  // direct port from worker (bypasses main thread)
    this.throttleCounter = 0;
    // Keep-alive: instead of exact silence between lines, a faint noise
    // (about -80 dB, far below hearing). Chrome closes its audio stream when
    // the output is all zeros, PipeWire then suspends the speaker and the codec
    // powers down, and waking them swallowed the first part of the next line
    // (heard on a laptop's built-in speakers, 2026-11-07).
    this.keepAlive = opts.keepAlive !== false;
    this.seed = 22222;
    // playback rate (set-rate): above 1 the voice is read faster, higher and quicker together, a small creature's
    // (a world voice's "rate", 2026-12-14: the Keeper's kobolds); read with linear interpolation between samples
    this.rate = 1;
    this.frac = 0;
    // growl (set-rate's growl: [Hz, depth]): a fast flutter of the loudness, a monster's rasp (the kobolds' 38 Hz, .55)
    this.growlHz = 0;
    this.growlDepth = 0;
    this.growlPhase = 0;

    this.port.onmessage = (e) => {
      const m = e.data || {};
      if (m.type === 'set_audio_port' && e.ports && e.ports.length) {
        this.audioPort = e.ports[0];
        this.audioPort.onmessage = (ev) => {
          const d = ev.data || {};
          if (d.type === 'audio') this.push(d.data);
          else if (d.type === 'reset') this.reset();
          else if (d.type === 'stream-ended') this.streamEnded = true;
          else if (d.type === 'set-min-buffer') this.minBufferSamples = d.samples | 0;
        };
      }
      if (m.type === 'audio') this.push(m.data);
      else if (m.type === 'reset') this.reset();
      else if (m.type === 'stream-ended') this.streamEnded = true;
      else if (m.type === 'set-min-buffer') this.minBufferSamples = m.samples | 0;
      else if (m.type === 'keep-alive') this.keepAlive = !!m.on;
      else if (m.type === 'set-rate') { this.rate = Math.max(.5, Math.min(2, +m.rate || 1)); this.frac = 0; const g = Array.isArray(m.growl) ? m.growl : []; this.growlHz = Math.max(0, Math.min(200, +g[0] || 0)); this.growlDepth = Math.max(0, Math.min(1, +g[1] || 0)); }
    };
  }

  growl() {
    if (!this.growlDepth) return 1;
    this.growlPhase += this.growlHz / sampleRate; if (this.growlPhase >= 1) this.growlPhase -= 1;
    return 1 - this.growlDepth * (.5 + .5 * Math.sin(2 * Math.PI * this.growlPhase));
  }

  // the keep-alive floor: tiny white noise
  floor() { if (!this.keepAlive) return 0; this.seed = (this.seed * 1103515245 + 12345) & 0x7fffffff; return (this.seed / 0x7fffffff - .5) * 2e-4; }

  reset() {
    this.readPos = 0;
    this.writePos = 0;
    this.buffered = 0;
    this.started = false;
    this.everStarted = false;
    this.streamEnded = false;
    this.underruns = 0;
    this.samplesPlayed = 0;
    this.drainedReported = false;
  }

  push(data) {
    const src = data instanceof Float32Array ? data : new Float32Array(data);
    for (let i = 0; i < src.length; i++) {
      if (this.buffered >= this.bufferSize) {
        this.readPos = (this.readPos + 1) % this.bufferSize;
        this.buffered--;
      }
      this.ring[this.writePos] = src[i];
      this.writePos = (this.writePos + 1) % this.bufferSize;
      this.buffered++;
    }
  }

  process(inputs, outputs) {
    const out = outputs[0][0];
    if (!out) return true;

    if (this.streamEnded && this.buffered === 0 && !this.drainedReported) {
      this.drainedReported = true;
      this.port.postMessage({ type: 'drained', samplesPlayed: this.samplesPlayed });
    }

    if (!this.started) {
      const threshold = this.everStarted ? this.resumeBufferSamples : this.minBufferSamples;
      if (this.buffered >= threshold || (this.streamEnded && this.buffered > 0)) {
        this.port.postMessage({ type: 'playback-started', buffered: this.buffered, resumed: this.everStarted });
        this.started = true;
        this.everStarted = true;
      } else {
        for (let i = 0; i < out.length; i++) out[i] = this.floor();
        this.report();
        return true;
      }
    }

    if (this.rate !== 1 || this.growlDepth > 0) {
      for (let i = 0; i < out.length; i++) {
        if (this.buffered > 1) {
          const a = this.ring[this.readPos], b = this.ring[(this.readPos + 1) % this.bufferSize];
          out[i] = (a + (b - a) * this.frac) * this.growl();
          this.frac += this.rate;
          while (this.frac >= 1 && this.buffered > 0) { this.frac -= 1; this.readPos = (this.readPos + 1) % this.bufferSize; this.buffered--; this.samplesPlayed++; }
        } else if (this.buffered === 1 && this.streamEnded) {
          out[i] = this.ring[this.readPos]; this.readPos = (this.readPos + 1) % this.bufferSize; this.buffered--; this.samplesPlayed++;
        } else {
          out[i] = this.floor();
          if (!this.streamEnded) this.underruns++;
          this.started = false;
        }
      }
      this.report();
      if (this.audioPort && this.buffered < this.targetBufferSamples) this.audioPort.postMessage({ type: 'capacity', buffered: this.buffered });
      return true;
    }

    for (let i = 0; i < out.length; i++) {
      if (this.buffered > 0) {
        out[i] = this.ring[this.readPos];
        this.readPos = (this.readPos + 1) % this.bufferSize;
        this.buffered--;
        this.samplesPlayed++;
      } else {
        out[i] = this.floor();
        if (!this.streamEnded) this.underruns++;
        this.started = false;
      }
    }

    this.report();

    // Send capacity back through the direct port if available, so the worker
    // can throttle if needed without involving the main thread.
    if (this.audioPort && this.buffered < this.targetBufferSamples) {
      this.audioPort.postMessage({ type: 'capacity', buffered: this.buffered });
    }
    return true;
  }

  report() {
    this.reportCounter++;
    if (this.reportCounter % 64 === 0) {
      this.port.postMessage({
        type: 'stats',
        buffered: this.buffered,
        bufferedMs: Math.round(this.buffered / sampleRate * 1000),
        underruns: this.underruns,
        samplesPlayed: this.samplesPlayed,
      });
    }
  }
}

registerProcessor('pocket-pcm-processor', PocketPCMProcessor);
