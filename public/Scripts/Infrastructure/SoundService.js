(function (Root) {
  'use strict';

  class SoundService {
    constructor(Storage) {
      this.Storage = Storage;
      this.Ctx = null;
      this.Enabled = this.Storage.Get('AbaloneSound', 'on') !== 'off';
    }

    IsEnabled() {
      return this.Enabled;
    }

    Toggle() {
      this.Enabled = !this.Enabled;
      this.Storage.Set('AbaloneSound', this.Enabled ? 'on' : 'off');
      return this.Enabled;
    }

    EnsureContext() {
      try {
        if (!this.Ctx) {
          const AudioCtx = Root.AudioContext || Root.webkitAudioContext;
          if (AudioCtx) this.Ctx = new AudioCtx();
        }
        if (this.Ctx && this.Ctx.state === 'suspended' && typeof this.Ctx.resume === 'function') {
          const ResumeResult = this.Ctx.resume();
          if (ResumeResult && typeof ResumeResult.catch === 'function') {
            ResumeResult.catch(() => {});
          }
        }
      } catch (_) {}
    }

    Play(Type) {
      if (!this.Enabled) return;
      try {
        this.EnsureContext();
        if (!this.Ctx) return;

        const Now = this.Ctx.currentTime;
        const Osc = this.Ctx.createOscillator();
        const Gain = this.Ctx.createGain();
        Osc.connect(Gain);
        Gain.connect(this.Ctx.destination);

        if (Type === 'select') {
          Osc.type = 'sine';
          Osc.frequency.setValueAtTime(520, Now);
          Osc.frequency.exponentialRampToValueAtTime(660, Now + 0.045);
          Gain.gain.setValueAtTime(0.06, Now);
          Gain.gain.exponentialRampToValueAtTime(0.001, Now + 0.05);
          Osc.start(Now);
          Osc.stop(Now + 0.055);
        } else if (Type === 'move') {
          Osc.type = 'triangle';
          Osc.frequency.setValueAtTime(240, Now);
          Osc.frequency.exponentialRampToValueAtTime(140, Now + 0.09);
          Gain.gain.setValueAtTime(0.12, Now);
          Gain.gain.exponentialRampToValueAtTime(0.001, Now + 0.095);
          Osc.start(Now);
          Osc.stop(Now + 0.1);
        } else if (Type === 'eject') {
          Osc.type = 'sine';
          Osc.frequency.setValueAtTime(360, Now);
          Osc.frequency.exponentialRampToValueAtTime(110, Now + 0.22);
          Gain.gain.setValueAtTime(0.16, Now);
          Gain.gain.exponentialRampToValueAtTime(0.001, Now + 0.24);
          Osc.start(Now);
          Osc.stop(Now + 0.25);
        } else if (Type === 'win') {
          [523.25, 659.25, 783.99].forEach((Freq, Idx) => {
            const NoteOsc = this.Ctx.createOscillator();
            const NoteGain = this.Ctx.createGain();
            NoteOsc.type = 'sine';
            NoteOsc.frequency.setValueAtTime(Freq, Now + Idx * 0.09);
            NoteGain.gain.setValueAtTime(0.09, Now + Idx * 0.09);
            NoteGain.gain.exponentialRampToValueAtTime(0.001, Now + Idx * 0.09 + 0.28);
            NoteOsc.connect(NoteGain);
            NoteGain.connect(this.Ctx.destination);
            NoteOsc.start(Now + Idx * 0.09);
            NoteOsc.stop(Now + Idx * 0.09 + 0.3);
          });
        }
      } catch (_) {}
    }
  }

  Root.SoundService = SoundService;
})(typeof self !== 'undefined' ? self : this);
