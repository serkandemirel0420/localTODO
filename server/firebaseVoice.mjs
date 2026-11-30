import { defineSecret } from 'firebase-functions/params';
import { onRequest } from 'firebase-functions/v2/https';
import { createVoiceRelayHandler } from './voiceRelay.mjs';

const apiKey = defineSecret('OPENAI_API_KEY');
const relayToken = defineSecret('VOICE_RELAY_TOKEN');
const sonioxApiKey = defineSecret('SONIOX_API_KEY');
let handleVoice;

export const voiceRelay = onRequest({
  secrets: [apiKey, relayToken, sonioxApiKey],
  invoker: 'public',
  memory: '256MiB',
  minInstances: 0,
  concurrency: 1,
  maxInstances: 1,
  timeoutSeconds: 60,
}, (request, response) => {
  handleVoice ??= createVoiceRelayHandler({
    apiKey: apiKey.value(),
    accessToken: relayToken.value(),
    sonioxApiKey: sonioxApiKey.value(),
    route: null,
  });
  return handleVoice(request, response);
});
