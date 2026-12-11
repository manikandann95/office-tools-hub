import { env, pipeline, type TextGenerationPipeline } from '@huggingface/transformers';

if (env.backends.onnx.wasm) {
  env.backends.onnx.wasm.numThreads = 2;
}

export interface WorkerRequest {
  id: string;
  type: 'generate';
  modelId: string;
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>;
  maxNewTokens: number;
  temperature: number;
}

export interface WorkerResponse {
  id: string;
  type: 'progress' | 'result' | 'error';
  status?: string;
  progress?: number;
  file?: string;
  device?: 'webgpu' | 'wasm';
  text?: string;
  error?: string;
}

let cachedModelId: string | null = null;
let cachedDevice: 'webgpu' | 'wasm' = 'wasm';
let generatorPromise: Promise<TextGenerationPipeline> | null = null;

async function hasWebGpu(): Promise<boolean> {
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

async function getGenerator(
  modelId: string,
  requestId: string
): Promise<{ pipe: TextGenerationPipeline; device: 'webgpu' | 'wasm' }> {
  if (generatorPromise && cachedModelId === modelId) {
    const pipe = await generatorPromise;
    return { pipe, device: cachedDevice };
  }

  cachedModelId = modelId;
  const useWebGpu = await hasWebGpu();
  const preferredDevice: 'webgpu' | 'wasm' = useWebGpu ? 'webgpu' : 'wasm';
  cachedDevice = preferredDevice;

  const postProgress = (info: Record<string, unknown>) => {
    const msg: WorkerResponse = {
      id: requestId,
      type: 'progress',
      status: typeof info.status === 'string' ? info.status : 'loading',
      progress: typeof info.progress === 'number' ? info.progress : undefined,
      file: typeof info.file === 'string' ? info.file : undefined,
      device: cachedDevice,
    };
    self.postMessage(msg);
  };

  generatorPromise = (async () => {
    try {
      return (await pipeline('text-generation', modelId, {
        device: preferredDevice,
        dtype: 'q4',
        progress_callback: postProgress,
      })) as unknown as TextGenerationPipeline;
    } catch (err) {
      if (preferredDevice === 'webgpu') {
        cachedDevice = 'wasm';
        return (await pipeline('text-generation', modelId, {
          device: 'wasm',
          dtype: 'q4',
          progress_callback: postProgress,
        })) as unknown as TextGenerationPipeline;
      }
      throw err;
    }
  })();

  const pipe = await generatorPromise;
  return { pipe, device: cachedDevice };
}

self.addEventListener('message', async (event: MessageEvent<WorkerRequest>) => {
  const req = event.data;
  if (req.type !== 'generate') return;

  try {
    const { pipe, device } = await getGenerator(req.modelId, req.id);
    const output = await pipe(req.messages, {
      max_new_tokens: req.maxNewTokens,
      temperature: req.temperature,
      do_sample: req.temperature > 0,
    });

    const first = Array.isArray(output) ? output[0] : output;
    const generated = (first as { generated_text?: unknown })?.generated_text;

    let replyText = '';
    if (Array.isArray(generated) && generated.length > 0) {
      const lastMsg = generated[generated.length - 1] as { content?: string };
      replyText = (lastMsg?.content ?? '').trim();
    } else if (typeof generated === 'string') {
      replyText = generated.trim();
    }

    const res: WorkerResponse = {
      id: req.id,
      type: 'result',
      device,
      text: replyText,
    };
    self.postMessage(res);
  } catch (err) {
    generatorPromise = null;
    const res: WorkerResponse = {
      id: req.id,
      type: 'error',
      error: err instanceof Error ? err.message : 'Local AI generation failed.',
    };
    self.postMessage(res);
  }
});
