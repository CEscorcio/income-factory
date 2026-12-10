
export const STORAGE_READ_ERRORS: string[] = [];
export async function dbg<T = unknown>(k: string): Promise<T | null> {
  const v = localStorage.getItem("if_" + k);
  if (v === null) return null;
  try {
    return JSON.parse(v) as T;
  } catch (error) {
    // Keep the unreadable value aside (autosave would overwrite it) and carry on without it.
    console.error("stored data unreadable", k, error);
    try {
      localStorage.setItem("if_corrupt_" + k, v);
    } catch (backupError) {
      console.error("backup of unreadable data failed", backupError);
    }
    STORAGE_READ_ERRORS.push(k);
    return null;
  }
}
export async function dbs(k: string, v: unknown): Promise<void> {
  try {
    localStorage.setItem("if_" + k, JSON.stringify(v));
  } catch (e) {
    const err = e as { name?: string; code?: number } | null;
    const quotaExceeded = !!(
      err &&
      (err.name === "QuotaExceededError" || err.name === "NS_ERROR_DOM_QUOTA_REACHED" || err.code === 22)
    );
    window.dispatchEvent(new CustomEvent("storage-write-failed", { detail: { key: k, quotaExceeded } }));
    throw e;
  }
}
