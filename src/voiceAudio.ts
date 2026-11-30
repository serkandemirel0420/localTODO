/** Keep three seconds of padding while avoiding the full 30-second encoder window for short clips. */
export function getVoiceAudioContext(durationSeconds: number): number {
  if (!Number.isFinite(durationSeconds) || durationSeconds < 0) return 1500;
  return Math.min(1500, Math.max(512, Math.ceil((durationSeconds + 3) * 50 / 256) * 256));
}

export const shouldProcessVoiceRecording = (durationSeconds: number): boolean => (
  Number.isFinite(durationSeconds) && durationSeconds >= 0.35
);
