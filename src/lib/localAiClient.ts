import type { WorkerRequest, WorkerResponse } from './localAiWorker';

export const DEFAULT_LOCAL_AI_MODEL = 'HuggingFaceTB/SmolLM2-360M-Instruct';

export interface LocalAiProgress {
  status: string;
  progress?: number;
  file?: string;
  device?: 'webgpu' | 'wasm';
}

export interface LocalAiGenerateParams {
  modelId?: string;
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>;
  maxNewTokens?: number;
  temperature?: number;
  onProgress?: (info: LocalAiProgress) => void;
}

let workerInstance: Worker | null = null;

function getWorker(): Worker {
  if (!workerInstance) {
    workerInstance = new Worker(new URL('./localAiWorker.ts', import.meta.url), {
      type: 'module',
    });
  }
  return workerInstance;
}

export function terminateLocalAiWorker(): void {
  if (workerInstance) {
    workerInstance.terminate();
    workerInstance = null;
  }
}

export function generateWithLocalAi(
  params: LocalAiGenerateParams
): Promise<{ text: string; device: 'webgpu' | 'wasm' }> {
  const worker = getWorker();
  const id = `ai-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  return new Promise((resolve, reject) => {
    const onMessage = (event: MessageEvent<WorkerResponse>) => {
      const msg = event.data;
      if (msg.id !== id) return;

      if (msg.type === 'progress') {
        params.onProgress?.({
          status: msg.status ?? 'Loading model...',
          progress: msg.progress,
          file: msg.file,
          device: msg.device,
        });
        return;
      }

      worker.removeEventListener('message', onMessage);
      worker.removeEventListener('error', onError);

      if (msg.type === 'error') {
        reject(new Error(msg.error || 'Local AI inference failed.'));
      } else {
        resolve({
          text: msg.text ?? '',
          device: msg.device ?? 'wasm',
        });
      }
    };

    const onError = (err: ErrorEvent) => {
      worker.removeEventListener('message', onMessage);
      worker.removeEventListener('error', onError);
      reject(new Error(err.message || 'Web Worker error during local AI inference.'));
    };

    worker.addEventListener('message', onMessage);
    worker.addEventListener('error', onError);

    const request: WorkerRequest = {
      id,
      type: 'generate',
      modelId: params.modelId ?? DEFAULT_LOCAL_AI_MODEL,
      messages: params.messages,
      maxNewTokens: params.maxNewTokens ?? 280,
      temperature: params.temperature ?? 0.65,
    };

    worker.postMessage(request);
  });
}
