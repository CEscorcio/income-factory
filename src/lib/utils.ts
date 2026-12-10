// @ts-nocheck
import { createElement } from 'react';

// ── Utilities ────────────────────────────────────────────────────────────────
export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export function csvEscapeCell(value) {
  let text = String(value ?? "");
  if (typeof value === "string" && /^[\s\uFEFF]*[=+\-@]/.test(text)) text = "'" + text;
  return /[;,"\r\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
}
export function writeStorageBatch(entries, removals = []) {
  const keys = [...new Set([...entries.map(([key]) => key), ...removals])];
  const previous = new Map(keys.map((key) => [key, localStorage.getItem(key)]));
  const changed = [];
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
        else localStorage.setItem(key, oldValue);
      } catch (rollbackError) {
        console.error("storage rollback failed", rollbackError);
      }
    }
    const quotaExceeded = !!(
      error &&
      (error.name === "QuotaExceededError" ||
        error.name === "NS_ERROR_DOM_QUOTA_REACHED" ||
        error.code === 22)
    );
    window.dispatchEvent(
      new CustomEvent("storage-write-failed", {
        detail: { key: changed[changed.length - 1], quotaExceeded },
      }),
    );
    throw error;
  }
}
export function removeStorageBatch(keys) {
  const previous = new Map(keys.map((key) => [key, localStorage.getItem(key)]));
  const removed = [];
  try {
    keys.forEach((key) => {
      localStorage.removeItem(key);
      removed.push(key);
    });
  } catch (error) {
    for (const key of removed.reverse()) {
      try {
        const oldValue = previous.get(key);
        if (oldValue !== null) localStorage.setItem(key, oldValue);
      } catch (rollbackError) {
        console.error("storage rollback failed", rollbackError);
      }
    }
    throw error;
  }
}
export function parseMarketNumber(value, label) {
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
