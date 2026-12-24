// Procedural storybook music: a soft pentatonic music-box arpeggio over
// warm pads, synthesized with WebAudio. Day plays in a bright major
// pentatonic, night slows into a dreamy minor, rain adds filtered noise.
// No audio files, no network - press P to mute.
export class ValeMusic {
  constructor() {
    this.ctx = null;
    this.on = true;
    this.step = 0;
    this.nextAt = 0;
    this.rainGain = null;
  }
  ensure() {
    if (this.ctx || typeof window === 'undefined') return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.5;
      // Gentle echo so single notes bloom like a valley.
      this.delay = this.ctx.createDelay(1);
      this.delay.delayTime.value = 0.34;
      const fb = this.ctx.createGain(); fb.gain.value = 0.32;
      const wet = this.ctx.createGain(); wet.gain.value = 0.25;
      this.delay.connect(fb).connect(this.delay);
      this.delay.connect(wet).connect(this.master);
      this.master.connect(this.ctx.destination);
      // Rain: looped filtered noise, gain follows the weather.
      const len = this.ctx.sampleRate * 2;
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      let last = 0;
      for (let i = 0; i < len; i++) { last = last * 0.72 + (Math.random() * 2 - 1) * 0.28; data[i] = last; }
      const src = this.ctx.createBufferSource();
      src.buffer = buf; src.loop = true;
      const filt = this.ctx.createBiquadFilter();
      filt.type = 'lowpass'; filt.frequency.value = 1400;
      this.rainGain = this.ctx.createGain(); this.rainGain.gain.value = 0;
      src.connect(filt).connect(this.rainGain).connect(this.master);
      src.start();
    } catch (e) { this.ctx = null; }
  }
  note(freq, at, dur, gain, type = 'sine') {
    const osc = this.ctx.createOscillator(), g = this.ctx.createGain();
    osc.type = type; osc.frequency.value = freq;
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(gain, at + 0.03);
    g.gain.exponentialRampToValueAtTime(0.0008, at + dur);
    osc.connect(g); g.connect(this.master); g.connect(this.delay);
    osc.start(at); osc.stop(at + dur + 0.05);
  }
  pad(freqs, at, dur) {
    for (const f of freqs) {
      const osc = this.ctx.createOscillator(), g = this.ctx.createGain();
      const filt = this.ctx.createBiquadFilter();
      osc.type = 'triangle'; osc.frequency.value = f;
      filt.type = 'lowpass'; filt.frequency.value = 900;
      g.gain.setValueAtTime(0, at);
      g.gain.linearRampToValueAtTime(0.028, at + dur * 0.35);
      g.gain.linearRampToValueAtTime(0, at + dur);
      osc.connect(filt).connect(g).connect(this.master);
      osc.start(at); osc.stop(at + dur + 0.05);
    }
  }
  // Called every frame with the sky state; schedules a little ahead.
  update(night, raining) {
    if (!this.on) return;
    this.ensure();
    if (!this.ctx) return;
    if (this.ctx.state === 'suspended') this.ctx.resume();
    const now = this.ctx.currentTime;
    if (this.rainGain) {
      this.rainGain.gain.setTargetAtTime(raining ? 0.16 : 0, now, 0.8);
    }
    if (this.nextAt < now) this.nextAt = now + 0.1;
    const beat = night > 0.5 ? 0.62 : 0.46;
    // Chord roots wandering a gentle I-vi-IV-V (day) / i-VI-III-VII (night).
    const roots = night > 0.5 ? [220, 174.61, 261.63, 196] : [261.63, 220, 174.61, 196];
    const scale = night > 0.5 ? [1, 1.189, 1.335, 1.498, 1.782, 2] : [1, 1.125, 1.26, 1.498, 1.682, 2];
    while (this.nextAt < now + 0.9) {
      const bar = Math.floor(this.step / 8) % 4;
      const root = roots[bar];
      if (this.step % 8 === 0) this.pad([root / 2, root * 0.75, root], this.nextAt, beat * 8);
      // Music-box melody: mostly stepwise, rests let the vale breathe.
      const seq = [4, -1, 3, 4, 5, -1, 4, 2, 3, -1, 2, 3, 1, -1, 2, 0];
      const idx = seq[this.step % 16];
      if (idx >= 0 && Math.random() > 0.18) {
        this.note(root * 2 * scale[idx], this.nextAt, 1.5, 0.055);
        if (this.step % 4 === 2) this.note(root * scale[idx], this.nextAt + beat / 2, 1.1, 0.03);
      }
      this.step += 1;
      this.nextAt += beat;
    }
  }
  toggle() {
    this.on = !this.on;
    if (this.master) this.master.gain.value = this.on ? 0.5 : 0;
    return this.on;
  }
  chime(freq, dur = 0.5, gain = 0.07) {
    this.ensure();
    if (!this.ctx || !this.on) return;
    this.note(freq, this.ctx.currentTime, dur, gain);
  }
}
