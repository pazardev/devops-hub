/** Play a loud, clear two-tone notification chime using Web Audio API. */
export function playAlertTone(): void {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    if (ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }

    const compressor = ctx.createDynamicsCompressor();
    compressor.connect(ctx.destination);

    const playNote = (freq: number, startOffset: number, duration: number, peakGain: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const start = ctx.currentTime + startOffset;
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq, start);

      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(peakGain, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, start + duration);

      osc.connect(gain);
      gain.connect(compressor);
      osc.start(start);
      osc.stop(start + duration + 0.02);
    };

    // Double chime: A5 -> E6, repeated once for unmistakable audibility
    playNote(880, 0, 0.22, 0.55);
    playNote(1318.5, 0.16, 0.3, 0.6);
    playNote(880, 0.42, 0.22, 0.55);
    playNote(1318.5, 0.58, 0.35, 0.65);

    setTimeout(() => {
      ctx.close().catch(() => {});
    }, 1200);
  } catch {
    // Ignore AudioContext errors if blocked by browser autoplay policy
  }
}
