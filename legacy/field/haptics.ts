export type HapticPattern = "tap" | "step" | "success" | "tamper";

const VIBRATE_MS: Record<HapticPattern, number | number[]> = {
  tap: 12,
  step: 14,
  success: [24, 42, 28, 42, 58],
  tamper: [75, 35, 75, 35, 95],
};

export const HAPTIC_LABELS: Record<HapticPattern, string> = {
  tap: "12ms tap",
  step: "14ms hash tick",
  success: "24·42·28·58ms verified chord",
  tamper: "75·35·75ms tamper buzz",
};

/**
 * Fires device hardware vibration via navigator.vibrate when supported,
 * and a clean subtle WebAudio tactile thump simulation (only on explicit gesture)
 * while returning the timing label for visual haptic indicator feedback.
 */
export function triggerHaptic(pattern: HapticPattern, soundEnabled = true): string {
  if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
    try {
      navigator.vibrate(VIBRATE_MS[pattern]);
    } catch {
      // Ignore platforms blocking vibration
    }
  }

  if (soundEnabled && typeof window !== "undefined") {
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        const ctx = new AudioCtx();
        const now = ctx.currentTime;
        const playPulse = (offsetSec: number, freq: number, durSec: number, gainPeak: number) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = pattern === "tamper" ? "sawtooth" : "sine";
          osc.frequency.setValueAtTime(freq, now + offsetSec);
          gain.gain.setValueAtTime(0.0001, now + offsetSec);
          gain.gain.exponentialRampToValueAtTime(gainPeak, now + offsetSec + 0.01);
          gain.gain.exponentialRampToValueAtTime(0.0001, now + offsetSec + durSec);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now + offsetSec);
          osc.stop(now + offsetSec + durSec + 0.01);
        };

        if (pattern === "tap" || pattern === "step") {
          playPulse(0, 420, 0.03, 0.018);
        } else if (pattern === "success") {
          playPulse(0, 523.25, 0.08, 0.03);
          playPulse(0.075, 659.25, 0.1, 0.035);
          playPulse(0.16, 783.99, 0.16, 0.04);
        } else {
          playPulse(0, 145, 0.09, 0.045);
          playPulse(0.11, 120, 0.11, 0.045);
        }

        window.setTimeout(() => {
          void ctx.close().catch(() => {});
        }, 650);
      }
    } catch {
      // Ignore WebAudio restrictions cleanly
    }
  }

  return HAPTIC_LABELS[pattern];
}
