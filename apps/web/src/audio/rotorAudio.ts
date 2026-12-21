import type { DroneAudioProfile } from '../sim/droneCatalog';

interface RotorVoice {
  osc: OscillatorNode;
  filter: BiquadFilterNode;
  gain: GainNode;
}

const ROTOR_DETUNE_OFFSETS = [0, 3.5, -2.5, 5.0];
const REFERENCE_RPM = 6000;

export class RotorAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private voices: RotorVoice[] = [];
  private profile: DroneAudioProfile;
  private unlocked = false;

  constructor(profile: DroneAudioProfile) {
    this.profile = { ...profile };
  }

  setProfile(profile: DroneAudioProfile): void {
    this.profile = { ...profile };
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const q = 0.7 + this.profile.ducted_resonance * 6.5;
    for (let i = 0; i < this.voices.length; i += 1) {
      this.voices[i].filter.Q.setTargetAtTime(q, now, 0.04);
    }
  }

  async unlock(): Promise<boolean> {
    const AudioCtx = globalThis.AudioContext;
    if (!AudioCtx) return false;

    if (!this.ctx) {
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.0;
      this.masterGain.connect(this.ctx.destination);

      const q = 0.7 + this.profile.ducted_resonance * 6.5;
      for (let i = 0; i < 4; i += 1) {
        const osc = this.ctx.createOscillator();
        osc.type = this.profile.ducted_resonance > 0.3 ? 'sawtooth' : 'triangle';
        osc.frequency.value = this.profile.audio_base_hz;
        osc.detune.value = ROTOR_DETUNE_OFFSETS[i];

        const filter = this.ctx.createBiquadFilter();
        filter.type = this.profile.ducted_resonance > 0.3 ? 'bandpass' : 'lowpass';
        filter.frequency.value = this.profile.audio_base_hz * 2.2;
        filter.Q.value = q;

        const gain = this.ctx.createGain();
        gain.gain.value = 0.0;

        osc.connect(filter);
        filter.connect(gain);
        gain.connect(this.masterGain);
        osc.start();
        this.voices.push({ osc, filter, gain });
      }
    }

    if (this.ctx.state === 'suspended') {
      await this.ctx.resume();
    }
    this.unlocked = this.ctx.state === 'running';
    return this.unlocked;
  }

  update(motorRpm: ArrayLike<number>, active: boolean): void {
    if (!this.ctx || !this.masterGain || !this.unlocked) return;
    const now = this.ctx.currentTime;
    this.masterGain.gain.setTargetAtTime(active ? 0.18 : 0.0, now, 0.03);

    for (let i = 0; i < 4 && i < this.voices.length; i += 1) {
      const rpm = Math.max(0, motorRpm[i] ?? 0);
      const ratio = rpm / REFERENCE_RPM;
      const freq = Math.max(40, this.profile.audio_base_hz * (0.35 + ratio * 1.15));
      const voiceGain = active ? Math.min(0.25, ratio * 0.22) : 0.0;
      const voice = this.voices[i];
      voice.osc.frequency.setTargetAtTime(freq, now, 0.02);
      voice.filter.frequency.setTargetAtTime(freq * (1.8 + this.profile.ducted_resonance), now, 0.02);
      voice.gain.gain.setTargetAtTime(voiceGain, now, 0.02);
    }
  }

  dispose(): void {
    for (let i = 0; i < this.voices.length; i += 1) {
      const v = this.voices[i];
      try { v.osc.stop(); } catch { /* already stopped */ }
      v.osc.disconnect();
      v.filter.disconnect();
      v.gain.disconnect();
    }
    this.voices = [];
    this.masterGain?.disconnect();
    this.masterGain = null;
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
    this.unlocked = false;
  }
}
