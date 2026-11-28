import { defineSecret } from 'firebase-functions/params';
import { onRequest } from 'firebase-functions/v2/https';
import { createVoiceRelayHandler } from './voiceRelay.mjs';

const apiKey = defineSecret('OPENAI_API_KEY');
const relayToken = defineSecret('VOICE_RELAY_TOKEN');
let handleVoice;

export const voiceRelay = onRequest({
  secrets: [apiKey, relayToken],
  invoker: 'public',
  concurrency: 1,
  maxInstances: 1,
  timeoutSeconds: 75,
}, (request, response) => {
  handleVoice ??= createVoiceRelayHandler({
    apiKey: apiKey.value(),
    accessToken: relayToken.value(),
    route: null,
  });
  return handleVoice(request, response);
});
