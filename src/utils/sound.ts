/**
 * Lightweight Web Audio + Web Speech feedback cues for zero-latency workout dopamine.
 * Gracefully no-ops in headless / non-browser test environments.
 */

let audioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) {
    try {
      audioCtx = new Ctx();
    } catch {
      return null;
    }
  }
  return audioCtx;
}

export function playTone(
  frequency: number,
  durationMs = 120,
  type: OscillatorType = 'triangle',
  volume = 0.14
): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(frequency, ctx.currentTime);
    gain.gain.setValueAtTime(volume, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + durationMs / 1000);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + durationMs / 1000);
  } catch {
    // Audio playback blocked before user gesture
  }
}

export function playRepChime(formScore: number): void {
  if (formScore >= 85) {
    playTone(587.33, 90, 'triangle', 0.14); // D5
    setTimeout(() => playTone(880, 140, 'triangle', 0.16), 75); // A5
  } else {
    playTone(440, 110, 'sine', 0.12);
  }
}

export function playFormAlertBeep(): void {
  playTone(220, 140, 'sawtooth', 0.08);
}

export function playUnlockFanfare(): void {
  const notes = [523.25, 659.25, 783.99, 1046.5];
  notes.forEach((n, idx) => {
    setTimeout(() => playTone(n, 160, 'triangle', 0.15), idx * 90);
  });
}

let lastSpokenAt = 0;
let lastSpokenText = '';

export function speakCue(text: string, minIntervalMs = 2800): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  const now = Date.now();
  if (text === lastSpokenText && now - lastSpokenAt < minIntervalMs * 2) return;
  if (now - lastSpokenAt < minIntervalMs) return;

  try {
    lastSpokenAt = now;
    lastSpokenText = text;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = 1.12;
    utterance.pitch = 1.0;
    utterance.volume = 0.9;
    window.speechSynthesis.speak(utterance);
  } catch {
    // Ignore speech synthesis errors on restricted devices
  }
}
