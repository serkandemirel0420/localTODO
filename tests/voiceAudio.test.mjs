import assert from 'node:assert/strict';
import test from 'node:test';
import { getVoiceAudioContext, shouldProcessVoiceRecording } from '../src/voiceAudio.ts';

test('uses a smaller encoder window for short clips without cutting off the recording', () => {
  assert.equal(getVoiceAudioContext(3), 512);
  assert.equal(getVoiceAudioContext(10), 768);
  assert.equal(getVoiceAudioContext(30), 1500);
  for (let seconds = 0; seconds <= 30; seconds += 0.25) {
    assert.ok(getVoiceAudioContext(seconds) >= seconds * 50);
  }
  assert.equal(getVoiceAudioContext(NaN), 1500);
});

test('accepts recordings past the previous cutoff and rejects very short or invalid durations', () => {
  assert.equal(shouldProcessVoiceRecording(0.34), false);
  assert.equal(shouldProcessVoiceRecording(0.35), true);
  assert.equal(shouldProcessVoiceRecording(19.99), true);
  assert.equal(shouldProcessVoiceRecording(20), true);
  assert.equal(shouldProcessVoiceRecording(90), true);
  assert.equal(shouldProcessVoiceRecording(Number.NaN), false);
});
