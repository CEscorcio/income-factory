
// ── Utilities ────────────────────────────────────────────────────────────────
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export function csvEscapeCell(value: unknown): string {
  let text = String(value ?? "");
  if (typeof value === "string" && /^[\s\uFEFF]*[=+\-@]/.test(text)) text = "'" + text;
  return /[;,"\r\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
}
export function writeStorageBatch(entries: [string, string][], removals: string[] = []): void {
  const keys = [...new Set([...entries.map(([key]) => key), ...removals])];
  const previous = new Map(keys.map((key) => [key, localStorage.getItem(key)]));
  const changed: string[] = [];
  try {
    entries.forEach(([key, value]) => {
      localStorage.setItem(key, value);
      changed.push(key);
    });
    removals.forEach((key) => {
      localStorage.removeItem(key);
      changed.push(key);
    });
  } catch (error) {
    for (const key of [...new Set(changed)].reverse()) {
      try {
        const oldValue = previous.get(key);
        if (oldValue === null) localStorage.removeItem(key);
        else if (oldValue !== undefined) localStorage.setItem(key, oldValue);
      } catch (rollbackError) {
        console.error("storage rollback failed", rollbackError);
      }
    }
    const err = error as { name?: string; code?: number } | null;
    const quotaExceeded = !!(
      err &&
      (err.name === "QuotaExceededError" ||
        err.name === "NS_ERROR_DOM_QUOTA_REACHED" ||
        err.code === 22)
    );
    window.dispatchEvent(
      new CustomEvent("storage-write-failed", {
        detail: { key: changed[changed.length - 1], quotaExceeded },
      }),
    );
    throw error;
  }
}
export function removeStorageBatch(keys: string[]): void {
  const previous = new Map(keys.map((key) => [key, localStorage.getItem(key)]));
  const removed: string[] = [];
  try {
    keys.forEach((key) => {
      localStorage.removeItem(key);
      removed.push(key);
    });
  } catch (error) {
    for (const key of removed.reverse()) {
      try {
        const oldValue = previous.get(key);
        if (oldValue != null) localStorage.setItem(key, oldValue);
      } catch (rollbackError) {
        console.error("storage rollback failed", rollbackError);
      }
    }
    throw error;
  }
}
export function parseMarketNumber(value: unknown, label: string): number {
  let number = String(value ?? "")
    .trim()
    .replace(/[\s\u00a0€$£]/g, "");
  if (!number) throw new Error(`${label} está vazio.`);
  if (number.includes(",") && number.includes(".")) {
    if (number.lastIndexOf(",") > number.lastIndexOf("."))
      number = number.replace(/\./g, "").replace(",", ".");
    else number = number.replace(/,/g, "");
  } else if (number.includes(",")) number = number.replace(",", ".");
  const parsed = Number(number);
  if (!Number.isFinite(parsed)) throw new Error(`${label} não é um número válido.`);
  return parsed;
}

// Message of a caught value (Error or anything else).
export function errMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
