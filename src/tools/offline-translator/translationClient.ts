import type {
  TranslateWorkerRequest,
  TranslateWorkerResponse,
} from './translationWorker';

export interface TranslationProgress {
  status: string;
  progress?: number;
  file?: string;
  device?: 'webgpu' | 'wasm';
}

let workerRef: Worker | null = null;

function getTranslationWorker(): Worker {
  if (!workerRef) {
    workerRef = new Worker(new URL('./translationWorker.ts', import.meta.url), {
      type: 'module',
    });
  }
  return workerRef;
}

export function terminateTranslationWorker(): void {
  if (workerRef) {
    workerRef.terminate();
    workerRef = null;
  }
}

function sendWorkerMessage<T>(
  req: Omit<TranslateWorkerRequest, 'id'>,
  onProgress?: (p: TranslationProgress) => void
): Promise<T> {
  const worker = getTranslationWorker();
  const id = `tr-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  return new Promise((resolve, reject) => {
    const onMessage = (event: MessageEvent<TranslateWorkerResponse>) => {
      const msg = event.data;
      if (msg.id !== id) return;

      if (msg.type === 'progress') {
        onProgress?.({
          status: msg.status ?? 'Working...',
          progress: msg.progress,
          file: msg.file,
          device: msg.device,
        });
        return;
      }

      worker.removeEventListener('message', onMessage);
      worker.removeEventListener('error', onError);

      if (msg.type === 'error') {
        reject(new Error(msg.error || 'Offline translator error.'));
      } else {
        resolve(msg as unknown as T);
      }
    };

    const onError = (err: ErrorEvent) => {
      worker.removeEventListener('message', onMessage);
      worker.removeEventListener('error', onError);
      reject(new Error(err.message || 'Translation Web Worker crashed.'));
    };

    worker.addEventListener('message', onMessage);
    worker.addEventListener('error', onError);
    worker.postMessage({ ...req, id });
  });
}

export async function preloadTranslatorModel(
  onProgress?: (p: TranslationProgress) => void
): Promise<'webgpu' | 'wasm'> {
  const res = await sendWorkerMessage<TranslateWorkerResponse>(
    { type: 'preload' },
    onProgress
  );
  return res.device ?? 'wasm';
}

export async function translateOfflineText(
  text: string,
  srcLang: string,
  tgtLang: string,
  onProgress?: (p: TranslationProgress) => void
): Promise<{ text: string; device: 'webgpu' | 'wasm' }> {
  const res = await sendWorkerMessage<TranslateWorkerResponse>(
    { type: 'translate', text, srcLang, tgtLang },
    onProgress
  );
  return {
    text: res.translatedText ?? '',
    device: res.device ?? 'wasm',
  };
}
