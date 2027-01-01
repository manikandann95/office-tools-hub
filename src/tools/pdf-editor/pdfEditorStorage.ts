import {
  PdfAnnotation,
  SavedSignatureItem,
  StoredPdfProject,
  StoredPdfProjectMeta,
} from './pdfEditorTypes';

const DB_NAME = 'office-tools-hub-pdf-editor';
const DB_VERSION = 1;
const STORE_PROJECTS = 'projects';
const STORE_SIGNATURES = 'signatures';
const STORE_META = 'meta';
const ACTIVE_PROJECT_KEY = 'activeProjectId';
const MAX_STORED_PROJECTS = 6;

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is unavailable in this browser context.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_PROJECTS)) {
        db.createObjectStore(STORE_PROJECTS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_SIGNATURES)) {
        db.createObjectStore(STORE_SIGNATURES, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_META)) {
        db.createObjectStore(STORE_META);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB.'));
  });
}

function runTx<T>(
  mode: IDBTransactionMode,
  storeNames: string[],
  executor: (stores: Record<string, IDBObjectStore>) => Promise<T> | T
): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(storeNames, mode);
        const stores: Record<string, IDBObjectStore> = {};
        for (const name of storeNames) {
          stores[name] = tx.objectStore(name);
        }
        let resultValue: T;
        Promise.resolve(executor(stores))
          .then((val) => {
            resultValue = val;
          })
          .catch(reject);

        tx.oncomplete = () => {
          db.close();
          resolve(resultValue);
        };
        tx.onerror = () => {
          db.close();
          reject(tx.error ?? new Error('IndexedDB transaction failed.'));
        };
      })
  );
}

function reqToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed.'));
  });
}

export async function savePdfProject(project: {
  id: string;
  fileName: string;
  pageCount: number;
  pdfBytes: Uint8Array;
  annotations: PdfAnnotation[];
}): Promise<void> {
  const record: StoredPdfProject = {
    id: project.id,
    fileName: project.fileName,
    pageCount: project.pageCount,
    annotationCount: project.annotations.length,
    updatedAt: Date.now(),
    fileSize: project.pdfBytes.byteLength,
    pdfBytes: project.pdfBytes.slice(),
    annotations: project.annotations,
  };

  await runTx('readwrite', [STORE_PROJECTS, STORE_META], async (stores) => {
    await reqToPromise(stores[STORE_PROJECTS].put(record));
    await reqToPromise(stores[STORE_META].put(record.id, ACTIVE_PROJECT_KEY));

    const all = (await reqToPromise(
      stores[STORE_PROJECTS].getAll()
    )) as StoredPdfProject[];
    if (all.length > MAX_STORED_PROJECTS) {
      all.sort((a, b) => b.updatedAt - a.updatedAt);
      for (const stale of all.slice(MAX_STORED_PROJECTS)) {
        if (stale.id !== record.id) {
          await reqToPromise(stores[STORE_PROJECTS].delete(stale.id));
        }
      }
    }
  });
}

export async function updateActiveProjectAnnotations(
  projectId: string,
  annotations: PdfAnnotation[]
): Promise<void> {
  await runTx('readwrite', [STORE_PROJECTS], async (stores) => {
    const existing = (await reqToPromise(
      stores[STORE_PROJECTS].get(projectId)
    )) as StoredPdfProject | undefined;
    if (!existing) return;
    existing.annotations = annotations;
    existing.annotationCount = annotations.length;
    existing.updatedAt = Date.now();
    await reqToPromise(stores[STORE_PROJECTS].put(existing));
  });
}

export async function loadActivePdfProject(): Promise<StoredPdfProject | null> {
  try {
    return await runTx('readonly', [STORE_PROJECTS, STORE_META], async (stores) => {
      const activeId = (await reqToPromise(
        stores[STORE_META].get(ACTIVE_PROJECT_KEY)
      )) as string | undefined;
      if (activeId) {
        const found = (await reqToPromise(
          stores[STORE_PROJECTS].get(activeId)
        )) as StoredPdfProject | undefined;
        if (found) return found;
      }
      const all = (await reqToPromise(
        stores[STORE_PROJECTS].getAll()
      )) as StoredPdfProject[];
      if (all.length === 0) return null;
      all.sort((a, b) => b.updatedAt - a.updatedAt);
      return all[0];
    });
  } catch {
    return null;
  }
}

export async function loadStoredProjectById(
  id: string
): Promise<StoredPdfProject | null> {
  try {
    return await runTx('readwrite', [STORE_PROJECTS, STORE_META], async (stores) => {
      const found = (await reqToPromise(
        stores[STORE_PROJECTS].get(id)
      )) as StoredPdfProject | undefined;
      if (!found) return null;
      await reqToPromise(stores[STORE_META].put(found.id, ACTIVE_PROJECT_KEY));
      return found;
    });
  } catch {
    return null;
  }
}

export async function listStoredProjects(): Promise<StoredPdfProjectMeta[]> {
  try {
    return await runTx('readonly', [STORE_PROJECTS], async (stores) => {
      const all = (await reqToPromise(
        stores[STORE_PROJECTS].getAll()
      )) as StoredPdfProject[];
      return all
        .map(({ id, fileName, pageCount, annotationCount, updatedAt, fileSize }) => ({
          id,
          fileName,
          pageCount,
          annotationCount,
          updatedAt,
          fileSize,
        }))
        .sort((a, b) => b.updatedAt - a.updatedAt);
    });
  } catch {
    return [];
  }
}

export async function deleteStoredProject(id: string): Promise<void> {
  await runTx('readwrite', [STORE_PROJECTS, STORE_META], async (stores) => {
    await reqToPromise(stores[STORE_PROJECTS].delete(id));
    const activeId = (await reqToPromise(
      stores[STORE_META].get(ACTIVE_PROJECT_KEY)
    )) as string | undefined;
    if (activeId === id) {
      await reqToPromise(stores[STORE_META].delete(ACTIVE_PROJECT_KEY));
    }
  });
}

export async function saveReusableSignature(
  item: SavedSignatureItem
): Promise<void> {
  await runTx('readwrite', [STORE_SIGNATURES], async (stores) => {
    await reqToPromise(stores[STORE_SIGNATURES].put(item));
  });
}

export async function listReusableSignatures(): Promise<SavedSignatureItem[]> {
  try {
    return await runTx('readonly', [STORE_SIGNATURES], async (stores) => {
      const all = (await reqToPromise(
        stores[STORE_SIGNATURES].getAll()
      )) as SavedSignatureItem[];
      return all.sort((a, b) => b.createdAt - a.createdAt);
    });
  } catch {
    return [];
  }
}

export async function deleteReusableSignature(id: string): Promise<void> {
  await runTx('readwrite', [STORE_SIGNATURES], async (stores) => {
    await reqToPromise(stores[STORE_SIGNATURES].delete(id));
  });
}

export async function clearAllEditorStorage(): Promise<void> {
  await runTx(
    'readwrite',
    [STORE_PROJECTS, STORE_SIGNATURES, STORE_META],
    async (stores) => {
      await reqToPromise(stores[STORE_PROJECTS].clear());
      await reqToPromise(stores[STORE_SIGNATURES].clear());
      await reqToPromise(stores[STORE_META].clear());
    }
  );
}
