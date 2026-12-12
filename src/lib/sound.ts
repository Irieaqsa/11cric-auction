class SoundEngine {
  private ctx: AudioContext | null = null;
  public muted = false;

  private ensureCtx(): AudioContext | null {
    if (this.muted) return null;
    if (!this.ctx && typeof window !== 'undefined') {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AC) this.ctx = new AC();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private tone(freq: number, duration: number, type: OscillatorType = 'sine', gain = 0.08, delay = 0) {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const t = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    g.gain.setValueAtTime(0.001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.001, t + duration);
    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + duration + 0.02);
  }

  playInitialBid() {
    this.tone(523.25, 0.11, 'triangle', 0.08, 0);
    this.tone(659.25, 0.14, 'triangle', 0.08, 0.07);
  }

  playBidTick() {
    this.tone(740, 0.07, 'triangle', 0.07, 0);
  }

  playUrgentTick() {
    this.tone(880, 0.05, 'sine', 0.045, 0);
  }

  playSoldHammer() {
    this.tone(180, 0.12, 'square', 0.07, 0);
    this.tone(140, 0.14, 'square', 0.07, 0.13);
    this.tone(523.25, 0.25, 'triangle', 0.09, 0.22);
    this.tone(659.25, 0.28, 'triangle', 0.09, 0.28);
    this.tone(783.99, 0.35, 'triangle', 0.1, 0.34);
  }

  playUnsold() {
    this.tone(240, 0.18, 'sine', 0.06, 0);
    this.tone(185, 0.26, 'sine', 0.06, 0.14);
  }
}

export const soundEngine = new SoundEngine();
