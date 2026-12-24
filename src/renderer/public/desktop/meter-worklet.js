// What the app is playing, measured on the audio thread: loudness, and `punch`, the bass's jump over its own recent
// level on every kick (two one-pole low-passes at 150 Hz), and `voice`, how loud the singing is: what's in the middle
// of the mix from 900 to 4000 Hz, where a voice stands out of the beat. Plain JS: it runs in the AudioWorklet scope, loaded by URL.
// A second-order low-pass or high-pass at `hz`, as [b0, b1, b2, a1, a2] (the usual cookbook ones, flat up to the corner).
const corner = (hz, high) => {
  const w = (2 * Math.PI * hz) / sampleRate, cos = Math.cos(w), alpha = Math.sin(w) * Math.SQRT1_2, a0 = 1 + alpha;
  const b = (high ? 1 + cos : 1 - cos) / 2 / a0;
  return [b, high ? -2 * b : 2 * b, b, (-2 * cos) / a0, (1 - alpha) / a0];
};

class MeterProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.lp1 = 0; this.lp2 = 0;
    this.envelope = 0; this.bassNow = 0; this.bassUsual = 0;
    this.decibels = -120; this.punch = 0; this.voice = -120;
    this.over = corner(900, true); this.under = corner(4000, false);
    this.o1 = 0; this.o2 = 0; this.u1 = 0; this.u2 = 0; this.sung = 0;
    this.blocks = 0;
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || input.length === 0 || !input[0] || input[0].length === 0) return true;
    const frames = input[0].length;
    const channels = input.length;
    const c = 1 - Math.exp((-2 * Math.PI * 150) / sampleRate);
    const over = this.over, under = this.under;
    let squares = 0, bassSquares = 0, voiceSquares = 0;
    for (let i = 0; i < frames; i++) {
      let mono = 0;
      for (let ch = 0; ch < channels; ch++) { const v = input[ch][i]; squares += v * v; mono += v; }
      mono /= channels;
      this.lp1 += c * (mono - this.lp1);
      this.lp2 += c * (this.lp1 - this.lp2);
      bassSquares += this.lp2 * this.lp2;
      const o = over[0] * mono + this.o1;
      this.o1 = over[1] * mono - over[3] * o + this.o2;
      this.o2 = over[2] * mono - over[4] * o;
      const u = under[0] * o + this.u1;
      this.u1 = under[1] * o - under[3] * u + this.u2;
      this.u2 = under[2] * o - under[4] * u;
      voiceSquares += u * u;
    }
    const rms = Math.sqrt(squares / (frames * channels));
    const bass = Math.sqrt(bassSquares / frames);
    const voice = Math.sqrt(voiceSquares / frames);
    const seconds = frames / sampleRate;
    const step = (t) => 1 - Math.exp(-seconds / t);
    this.envelope += (rms - this.envelope) * (rms > this.envelope ? step(0.005) : step(0.05));
    this.bassNow += (bass - this.bassNow) * (bass > this.bassNow ? step(0.004) : step(0.06));
    this.bassUsual += (bass - this.bassUsual) * step(1.2);
    this.decibels = Math.max(20 * Math.log10(Math.max(this.envelope, 1e-6)), -120);
    this.punch = this.bassUsual > 0.0005 ? this.bassNow / this.bassUsual : 0;
    this.sung += (voice - this.sung) * (voice > this.sung ? step(0.02) : step(0.09));
    this.voice = Math.max(20 * Math.log10(Math.max(this.sung, 1e-6)), -120);
    // About every 8 ms is plenty: the light draws at most 60 times a second.
    if (++this.blocks % 3 === 0) this.port.postMessage({ decibels: this.decibels, punch: this.punch, voice: this.voice });
    return true;
  }
}
registerProcessor('desktop-meter', MeterProcessor);
