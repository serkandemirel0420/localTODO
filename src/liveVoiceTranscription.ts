import { DeviceEventEmitter } from 'react-native';
import type { OpenAIVoiceConnection, VoiceLanguage } from './openAIVoice';

type NativeWebSocketConstructor = new (
  url: string, protocols: null, options: { headers: Record<string, string> },
) => WebSocket;

export type LiveVoiceStatus = 'connecting' | 'live' | 'fallback' | 'committing' | 'closed';
export type LiveVoiceProvider = 'soniox' | 'openai' | null;
export type LiveVoiceFallbackReason = 'soniox_balance' | null;

export type LiveVoiceSnapshot = {
  status: LiveVoiceStatus;
  provider: LiveVoiceProvider;
  fallbackReason: LiveVoiceFallbackReason;
  partial: string;
  settled: string;
  active: string;
  level: number;
};

export type LiveVoiceOptions = {
  lists?: string[];
  knownTags?: string[];
};

export type FormattedLiveTranscript = {
  full: string;
  leading: string;
  recent: string;
};

const CONNECT_TIMEOUT_MS = 10_000;
const COMMIT_TIMEOUT_MS = 8_000;
const MAX_PENDING_CHUNKS = 250;
const RECENT_TAIL_CHARS = 72;
const BASE64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const BASE64_LOOKUP = new Uint8Array(128).fill(255);
for (let i = 0; i < BASE64_ALPHABET.length; i += 1) {
  BASE64_LOOKUP[BASE64_ALPHABET.charCodeAt(i)] = i;
}

/** Pure JS base64-to-bytes decoder compatible with Hermes, React Native, browsers, and Node. */
export function base64ToBytes(base64: string): Uint8Array {
  const clean = base64.replace(/[^A-Za-z0-9+/=]/g, '');
  if (!clean.length) return new Uint8Array(0);
  const padding = clean.endsWith('==') ? 2 : clean.endsWith('=') ? 1 : 0;
  const outputLength = Math.max(0, ((clean.length * 3) >> 2) - padding);
  const out = new Uint8Array(outputLength);
  let outIndex = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const c0 = BASE64_LOOKUP[clean.charCodeAt(i)] ?? 0;
    const c1 = BASE64_LOOKUP[clean.charCodeAt(i + 1)] ?? 0;
    const c2 = clean[i + 2] === '=' ? 0 : (BASE64_LOOKUP[clean.charCodeAt(i + 2)] ?? 0);
    const c3 = clean[i + 3] === '=' ? 0 : (BASE64_LOOKUP[clean.charCodeAt(i + 3)] ?? 0);
    const triple = (c0 << 18) | (c1 << 12) | (c2 << 6) | c3;
    if (outIndex < outputLength) out[outIndex++] = (triple >> 16) & 0xff;
    if (outIndex < outputLength) out[outIndex++] = (triple >> 8) & 0xff;
    if (outIndex < outputLength) out[outIndex++] = triple & 0xff;
  }
  return out;
}

let nextStreamId = 0;

/** Clean hesitation ellipses for live display and highlight the latest spoken tail without truncating. */
export function formatLiveTranscriptDisplay(raw: string): FormattedLiveTranscript {
  const full = raw
    .replace(/(?:^|\s)(?:\.{2,}|…+)(?=\s|$)/g, ' ')
    .replace(/\.{3,}|…+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!full) return { full: '', leading: '', recent: '' };
  if (full.length <= RECENT_TAIL_CHARS) return { full, leading: '', recent: full };
  const targetIndex = full.length - RECENT_TAIL_CHARS;
  const nextSpace = full.indexOf(' ', targetIndex);
  const splitAt = nextSpace > 0 && nextSpace < full.length - 8
    ? nextSpace
    : full.lastIndexOf(' ', targetIndex);
  if (splitAt <= 0) return { full, leading: '', recent: full };
  return {
    full,
    leading: full.slice(0, splitAt).trimEnd(),
    recent: full.slice(splitAt).trimStart(),
  };
}

export function startLiveVoiceTranscription(
  connection: OpenAIVoiceConnection,
  language: VoiceLanguage,
  options?: LiveVoiceOptions,
) {
  const id = String(++nextStreamId);
  const controller = new AbortController();
  const pendingAudio: string[] = [];
  const listeners = new Set<() => void>();
  const levelListeners = new Set<(level: number) => void>();
  const segments = new Map<string, { text: string; completed: boolean }>();
  let provider: LiveVoiceProvider = null;
  let fallbackReason: LiveVoiceFallbackReason = null;
  let sonioxFinalText = '';
  let sonioxNonFinalText = '';
  let socket: WebSocket | undefined;
  let ready = false;
  let closed = false;
  let streamEnded = false;
  let hasAudio = false;
  let committing = false;
  let status: LiveVoiceStatus = 'connecting';
  let settled = '';
  let active = '';
  let partial = '';
  let level = 0;
  let snapshot: LiveVoiceSnapshot = { status, provider, fallbackReason, partial, settled, active, level };
  let resolveTranscript: (transcript: string | null) => void = () => {};
  let transcriptResolved = false;
  const transcript = new Promise<string | null>((resolve) => { resolveTranscript = resolve; });
  let timeout: ReturnType<typeof setTimeout> | undefined = setTimeout(() => {
    console.warn('[LiveVoice] connect timeout, entering fallback');
    enterFallback();
  }, CONNECT_TIMEOUT_MS);

  function publish() {
    if (
      snapshot.status === status
      && snapshot.provider === provider
      && snapshot.fallbackReason === fallbackReason
      && snapshot.partial === partial
      && snapshot.settled === settled
      && snapshot.active === active
    ) {
      return;
    }
    snapshot = { status, provider, fallbackReason, partial, settled, active, level: 0 };
    for (const listener of listeners) listener();
  }

  function publishLevel(nextLevel: number) {
    if (nextLevel === level) return;
    level = nextLevel;
    for (const listener of levelListeners) listener(level);
  }

  function resolveOnce(value: string | null) {
    if (transcriptResolved) return;
    transcriptResolved = true;
    resolveTranscript(value);
  }

  function rebuildText() {
    const settledParts: string[] = [];
    const activeParts: string[] = [];
    for (const segment of segments.values()) {
      const cleaned = segment.text.trim();
      if (!cleaned) continue;
      if (segment.completed) settledParts.push(cleaned);
      else activeParts.push(cleaned);
    }
    settled = settledParts.join(' ');
    active = activeParts.join(' ');
    partial = [...settledParts, ...activeParts].join(' ');
  }

  function teardownTransport() {
    if (timeout !== undefined) {
      clearTimeout(timeout);
      timeout = undefined;
    }
    controller.abort();
    const currentSocket = socket;
    socket = undefined;
    if (currentSocket) {
      currentSocket.onopen = null;
      currentSocket.onclose = null;
      currentSocket.onerror = null;
      currentSocket.onmessage = null;
      try {
        currentSocket.close();
      } catch {
        // Ignore close errors on already-closed sockets.
      }
    }
    pendingAudio.length = 0;
  }

  function enterFallback() {
    if (closed || streamEnded) return;
    streamEnded = true;
    ready = false;
    teardownTransport();
    status = 'fallback';
    resolveOnce(null);
    publish();
  }

  function close(finalTranscript: string | null = null) {
    if (closed) return;
    closed = true;
    streamEnded = true;
    ready = false;
    teardownTransport();
    subscription.remove();
    status = 'closed';
    publishLevel(0);
    publish();
    listeners.clear();
    levelListeners.clear();
    resolveOnce(finalTranscript);
  }

  function sendRaw(payload: string | Uint8Array) {
    try {
      socket?.send(payload);
    } catch {
      if (committing) close(null);
      else enterFallback();
    }
  }

  function send(event: object) {
    sendRaw(JSON.stringify(event));
  }

  function append(audio: string) {
    hasAudio = true;
    if (provider === 'soniox') {
      const bytes = base64ToBytes(audio);
      if (bytes.byteLength > 0) sendRaw(bytes);
    } else {
      send({ type: 'input_audio_buffer.append', audio });
    }
  }

  const subscription = DeviceEventEmitter.addListener(
    'LocalTodoVoiceChunk',
    (chunk: { id: string; audio: string; level?: number }) => {
      if (closed || chunk.id !== id) return;
      if (typeof chunk.level === 'number' && Number.isFinite(chunk.level)) {
        const nextLevel = Math.max(0, Math.min(1, Math.round(chunk.level * 20) / 20));
        publishLevel(nextLevel);
      }
      if (streamEnded || !chunk.audio) return;
      if (ready) append(chunk.audio);
      else if (pendingAudio.length < MAX_PENDING_CHUNKS) pendingAudio.push(chunk.audio);
    },
  );

  const hasContextBody = Boolean(options?.lists?.length || options?.knownTags?.length);
  const headers: Record<string, string> = {
    Authorization: `Bearer ${connection.token}`,
    'X-LocalTodo-Realtime': language,
    ...(hasContextBody && { 'Content-Type': 'application/json' }),
  };

  void fetch(connection.url, {
    method: 'POST',
    headers,
    ...(hasContextBody && {
      body: JSON.stringify({
        lists: options?.lists ?? [],
        knownTags: options?.knownTags ?? [],
      }),
    }),
    signal: controller.signal,
  }).then(async (response) => {
    if (!response.ok) {
      console.warn(`[LiveVoice] relay realtime handshake failed: HTTP ${response.status}`);
      return enterFallback();
    }
    const payload = await response.json();
    if (closed || streamEnded) return;
    const NativeWebSocket = WebSocket as unknown as NativeWebSocketConstructor;

    if (
      payload?.provider === 'soniox'
      && typeof payload.value === 'string'
      && payload.value
      && payload.config
      && typeof payload.config === 'object'
    ) {
      provider = 'soniox';
      const wsUrl = typeof payload.url === 'string' && payload.url.startsWith('wss://')
        ? payload.url
        : 'wss://stt-rt.soniox.com/transcribe-websocket';
      socket = new NativeWebSocket(wsUrl, null, {
        headers: { Authorization: `Bearer ${payload.value}` },
      });
      socket.onopen = () => {
        if (closed || streamEnded) return;
        if (timeout !== undefined) {
          clearTimeout(timeout);
          timeout = undefined;
        }
        send(payload.config);
        ready = true;
        status = 'live';
        for (const audio of pendingAudio) append(audio);
        pendingAudio.length = 0;
        publish();
      };
      socket.onclose = (event) => {
        const closeEvent = event as { code?: number; reason?: string } | undefined;
        if (committing) {
          close(partial.trim() || null);
        } else {
          console.warn(`[LiveVoice] Soniox closed before commit (code=${closeEvent?.code ?? ''} reason=${closeEvent?.reason ?? ''})`);
          enterFallback();
        }
      };
      socket.onerror = (event) => {
        const errEvent = event as { message?: string } | undefined;
        console.warn(`[LiveVoice] Soniox socket error: ${errEvent?.message ?? 'unknown'}`);
        if (committing) close(partial.trim() || null);
        else enterFallback();
      };
      socket.onmessage = ({ data }) => {
        if (closed || streamEnded || typeof data !== 'string') return;
        try {
          const event = JSON.parse(data);
          if (Boolean(event?.error_code) || Boolean(event?.error_message) || Boolean(event?.error_type)) {
            console.warn(`[LiveVoice] Soniox error: code=${event?.error_code ?? ''} type=${event?.error_type ?? ''} msg=${event?.error_message ?? ''}`);
            if (event?.error_code === 402 || event?.error_type === 'organization_balance_exhausted') {
              fallbackReason = 'soniox_balance';
            }
            if (committing) close(null);
            else enterFallback();
            return;
          }
          if (Array.isArray(event?.tokens)) {
            let nextNonFinal = '';
            for (const token of event.tokens) {
              if (!token || typeof token.text !== 'string') continue;
              if (token.text === '<end>' || token.text === '<fin>') continue;
              if (token.is_final === true) sonioxFinalText += token.text;
              else nextNonFinal += token.text;
            }
            sonioxNonFinalText = nextNonFinal;
            settled = sonioxFinalText.trim();
            active = sonioxNonFinalText.trim();
            partial = (sonioxFinalText + sonioxNonFinalText).trim();
            publish();
          }
          if (event?.finished === true) {
            close(partial.trim() || null);
          }
        } catch (err) {
          console.warn(`[LiveVoice] Soniox message parse error: ${err instanceof Error ? err.message : 'unknown'}`);
          if (committing) close(null);
          else enterFallback();
        }
      };
      return;
    }

    const { value, session } = payload ?? {};
    if (typeof value !== 'string' || session?.type !== 'transcription') {
      console.warn('[LiveVoice] unexpected relay payload, entering fallback');
      return enterFallback();
    }
    provider = 'openai';
    // React Native accepts request headers through its third constructor argument.
    socket = new NativeWebSocket('wss://api.openai.com/v1/realtime?intent=transcription', null, {
      headers: { Authorization: `Bearer ${value}` },
    });
    socket.onopen = () => send({ type: 'session.update', session });
    socket.onclose = () => {
      if (committing) close(null);
      else enterFallback();
    };
    socket.onerror = () => {
      if (committing) close(null);
      else enterFallback();
    };
    socket.onmessage = ({ data }) => {
      if (closed || streamEnded || typeof data !== 'string') return;
      try {
        const event = JSON.parse(data);
        const itemId = typeof event.item_id === 'string' && event.item_id ? event.item_id : '__default__';
        switch (event.type) {
          case 'session.updated':
            if (timeout !== undefined) {
              clearTimeout(timeout);
              timeout = undefined;
            }
            ready = true;
            status = 'live';
            for (const audio of pendingAudio) append(audio);
            pendingAudio.length = 0;
            publish();
            break;
          case 'conversation.item.input_audio_transcription.delta':
            if (typeof event.delta === 'string' && event.delta) {
              const existing = segments.get(itemId);
              if (existing && !existing.completed) {
                existing.text += event.delta;
              } else if (!existing) {
                segments.set(itemId, { text: event.delta, completed: false });
              }
              rebuildText();
              publish();
            }
            break;
          case 'conversation.item.input_audio_transcription.completed': {
            const finalized = typeof event.transcript === 'string'
              ? event.transcript.trim()
              : (segments.get(itemId)?.text.trim() ?? '');
            segments.set(itemId, { text: finalized, completed: true });
            rebuildText();
            if (committing) {
              close(partial.trim() || null);
            } else {
              publish();
            }
            break;
          }
          case 'conversation.item.input_audio_transcription.failed':
          case 'error':
            if (committing) close(null);
            else enterFallback();
            break;
        }
      } catch {
        if (committing) close(null);
        else enterFallback();
      }
    };
  }).catch(() => {
    if (committing) close(null);
    else enterFallback();
  });

  return {
    id,
    close,
    getPartial: () => partial,
    getLevel: () => level,
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    subscribeLevel(listener: (nextLevel: number) => void) {
      levelListeners.add(listener);
      return () => { levelListeners.delete(listener); };
    },
    finish() {
      if (!closed && !committing) {
        if (streamEnded || !ready || !hasAudio) {
          close(null);
        } else {
          committing = true;
          status = 'committing';
          publish();
          // Reuse already-streamed partial text on commit timeout instead of re-billing via WAV fallback.
          timeout = setTimeout(() => close(partial.trim() || null), COMMIT_TIMEOUT_MS);
          if (provider === 'soniox') sendRaw('');
          else send({ type: 'input_audio_buffer.commit' });
        }
      }
      return transcript;
    },
  };
}
