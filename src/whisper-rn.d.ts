declare module 'whisper.rn' {
  export interface WhisperContext {
    transcribe(path: string, options?: { language?: string; maxThreads?: number; audioCtx?: number }): {
      promise: Promise<{ result: string }>;
      stop: () => Promise<void>;
    };
    release(): Promise<void>;
  }
  export function initWhisper(options: { filePath: string; useGpu?: boolean }): Promise<WhisperContext>;
}
