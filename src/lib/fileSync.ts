// Writes the data file straight to disk on every change, where the browser allows it (File
// System Access API: Chrome and Edge on a computer). The file handle lives in IndexedDB
// (database `income-factory`, store `handles`), so the link survives a reload; the browser
// may then ask again for permission, which needs a click (`resume`). Elsewhere the app keeps
// the Export button only.
import { formatJson } from './dataFile';

type Perm = "granted" | "denied" | "prompt";
interface WritableHandle extends FileSystemFileHandle {
  queryPermission?: (o: { mode: "readwrite" }) => Promise<Perm>;
  requestPermission?: (o: { mode: "readwrite" }) => Promise<Perm>;
}
type SavePicker = (o: {
  suggestedName?: string;
  types?: { description: string; accept: Record<string, string[]> }[];
}) => Promise<WritableHandle>;

const DB = "income-factory";
const STORE = "handles";
const KEY = "dataFile";

export function fileSyncSupported(): boolean {
  return typeof window !== "undefined" && typeof (window as unknown as { showSaveFilePicker?: SavePicker }).showSaveFilePicker === "function";
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const r = fn(db.transaction(STORE, mode).objectStore(STORE));
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
  } finally {
    db.close();
  }
}

export async function loadFileHandle(): Promise<WritableHandle | null> {
  if (!fileSyncSupported()) return null;
  try {
    return ((await tx("readonly", (s) => s.get(KEY))) as WritableHandle | undefined) || null;
  } catch {
    return null;
  }
}
export async function storeFileHandle(h: WritableHandle | null): Promise<void> {
  if (h) await tx("readwrite", (s) => s.put(h, KEY));
  else await tx("readwrite", (s) => s.delete(KEY));
}

/** Asks where to save (an existing file is replaced, after the browser's own confirmation). */
export async function pickDataFile(suggestedName: string): Promise<WritableHandle> {
  const picker = (window as unknown as { showSaveFilePicker: SavePicker }).showSaveFilePicker;
  return picker({
    suggestedName,
    types: [{ description: "Income Factory", accept: { "application/json": [".json"] } }],
  });
}

/** Read-write permission; `ask` shows the browser's prompt (needs a click). */
export async function filePermission(h: WritableHandle, ask: boolean): Promise<Perm> {
  const o = { mode: "readwrite" as const };
  const now = h.queryPermission ? await h.queryPermission(o) : "granted";
  if (now === "granted" || !ask || !h.requestPermission) return now;
  return h.requestPermission(o);
}

export async function writeDataFile(h: WritableHandle, data: unknown): Promise<void> {
  const w = await h.createWritable();
  await w.write(formatJson(data) + "\n");
  await w.close();
}

export type { WritableHandle };
