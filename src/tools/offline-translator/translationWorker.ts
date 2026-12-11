import { env, pipeline, type TranslationPipeline } from '@huggingface/transformers';

// Cap WASM threads so heavy offline models don't saturate every CPU core and freeze the PC.
if (env.backends.onnx.wasm) {
  env.backends.onnx.wasm.numThreads = 2;
}

export const NLLB_MODEL_ID = 'Xenova/nllb-200-distilled-600M';

export interface TranslateWorkerRequest {
  id: string;
  type: 'preload' | 'translate';
  text?: string;
  srcLang?: string;
  tgtLang?: string;
}

export interface TranslateWorkerResponse {
  id: string;
  type: 'progress' | 'ready' | 'result' | 'error';
  status?: string;
  progress?: number;
  file?: string;
  device?: 'webgpu' | 'wasm';
  translatedText?: string;
  chunkCurrent?: number;
  chunkTotal?: number;
  error?: string;
}

let translatorPromise: Promise<TranslationPipeline> | null = null;
let activeDevice: 'webgpu' | 'wasm' = 'wasm';

async function detectWebGpu(): Promise<boolean> {
  try {
    const nav = self.navigator as Navigator & {
      gpu?: { requestAdapter: () => Promise<unknown | null> };
    };
    if (!nav.gpu) return false;
    const adapter = await nav.gpu.requestAdapter();
    return Boolean(adapter);
  } catch {
    return false;
  }
}

async function getTranslator(requestId: string): Promise<{
  pipe: TranslationPipeline;
  device: 'webgpu' | 'wasm';
}> {
  if (translatorPromise) {
    const pipe = await translatorPromise;
    return { pipe, device: activeDevice };
  }

  const useWebGpu = await detectWebGpu();
  const preferred: 'webgpu' | 'wasm' = useWebGpu ? 'webgpu' : 'wasm';
  activeDevice = preferred;

  const postProgress = (info: Record<string, unknown>) => {
    const msg: TranslateWorkerResponse = {
      id: requestId,
      type: 'progress',
      status: typeof info.status === 'string' ? info.status : 'Downloading model...',
      progress: typeof info.progress === 'number' ? info.progress : undefined,
      file: typeof info.file === 'string' ? info.file : undefined,
      device: activeDevice,
    };
    self.postMessage(msg);
  };

  translatorPromise = (async () => {
    try {
      return (await pipeline('translation', NLLB_MODEL_ID, {
        device: preferred,
        dtype: 'q4',
        progress_callback: postProgress,
      })) as unknown as TranslationPipeline;
    } catch (err) {
      if (preferred === 'webgpu') {
        activeDevice = 'wasm';
        return (await pipeline('translation', NLLB_MODEL_ID, {
          device: 'wasm',
          dtype: 'q4',
          progress_callback: postProgress,
        })) as unknown as TranslationPipeline;
      }
      throw err;
    }
  })();

  const pipe = await translatorPromise;
  return { pipe, device: activeDevice };
}

/**
 * Splits multi-paragraph text into manageable chunks so long documents translate cleanly.
 */
function splitIntoChunks(text: string): Array<{ text: string; isNewlineBreak: boolean }> {
  const paragraphs = text.split(/\n/);
  const chunks: Array<{ text: string; isNewlineBreak: boolean }> = [];

  for (let pIdx = 0; pIdx < paragraphs.length; pIdx++) {
    const para = paragraphs[pIdx].trim();
    if (!para) {
      chunks.push({ text: '', isNewlineBreak: true });
      continue;
    }

    // Split long paragraphs by sentence boundaries (~320 chars max per chunk)
    const sentences = para.match(/[^.!?।]+[.!?।]*\s*/g) ?? [para];
    let buffer = '';
    for (const s of sentences) {
      if ((buffer + s).length > 320 && buffer.trim()) {
        chunks.push({ text: buffer.trim(), isNewlineBreak: false });
        buffer = s;
      } else {
        buffer += s;
      }
    }
    if (buffer.trim()) {
      chunks.push({ text: buffer.trim(), isNewlineBreak: true });
    }
  }

  return chunks;
}

self.addEventListener('message', async (event: MessageEvent<TranslateWorkerRequest>) => {
  const req = event.data;

  try {
    const { pipe, device } = await getTranslator(req.id);

    if (req.type === 'preload') {
      self.postMessage({
        id: req.id,
        type: 'ready',
        device,
      } satisfies TranslateWorkerResponse);
      return;
    }

    if (req.type === 'translate') {
      const sourceText = req.text ?? '';
      const srcLang = req.srcLang ?? 'eng_Latn';
      const tgtLang = req.tgtLang ?? 'tam_Taml';

      const chunks = splitIntoChunks(sourceText);
      const nonEmptyTotal = chunks.filter((c) => c.text.length > 0).length;
      let doneCount = 0;
      let out = '';

      for (const chunk of chunks) {
        if (!chunk.text) {
          out += '\n';
          continue;
        }

        doneCount++;
        self.postMessage({
          id: req.id,
          type: 'progress',
          status: `Translating segment ${doneCount}/${nonEmptyTotal}...`,
          progress: Math.round(((doneCount - 1) / Math.max(1, nonEmptyTotal)) * 100),
          chunkCurrent: doneCount,
          chunkTotal: nonEmptyTotal,
          device,
        } satisfies TranslateWorkerResponse);

        const result = await pipe(chunk.text, {
          src_lang: srcLang,
          tgt_lang: tgtLang,
          max_new_tokens: 256,
        } as Record<string, unknown>);

        const first = Array.isArray(result) ? result[0] : result;
        const translated =
          (first as { translation_text?: string })?.translation_text?.trim() ?? '';

        out += translated + (chunk.isNewlineBreak ? '\n' : ' ');
      }

      self.postMessage({
        id: req.id,
        type: 'result',
        device,
        translatedText: out.trim(),
      } satisfies TranslateWorkerResponse);
    }
  } catch (err) {
    translatorPromise = null;
    self.postMessage({
      id: req.id,
      type: 'error',
      error: err instanceof Error ? err.message : 'Translation failed.',
    } satisfies TranslateWorkerResponse);
  }
});
