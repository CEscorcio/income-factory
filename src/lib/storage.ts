// @ts-nocheck

export const STORAGE_READ_ERRORS = [];
export async function dbg(k) {
  const v = localStorage.getItem("if_" + k);
  if (v === null) return null;
  try {
    return JSON.parse(v);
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
export async function dbs(k, v) {
  try {
    localStorage.setItem("if_" + k, JSON.stringify(v));
  } catch (e) {
    const quotaExceeded = !!(
      e &&
      (e.name === "QuotaExceededError" || e.name === "NS_ERROR_DOM_QUOTA_REACHED" || e.code === 22)
    );
    window.dispatchEvent(new CustomEvent("storage-write-failed", { detail: { key: k, quotaExceeded } }));
    throw e;
  }
}
