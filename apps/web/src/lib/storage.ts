export function readStoredString(key: string): string | null {
  if (typeof window === "undefined") return null;
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function readStoredNumber(key: string): number | null {
  const raw = readStoredString(key);
  if (raw === null) return null;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : null;
}

export function writeStoredValue(key: string, value: string | null): void {
  if (typeof window === "undefined") return;
  try {
    if (value === null) {
      localStorage.removeItem(key);
    } else {
      localStorage.setItem(key, value);
    }
  } catch {
    // ignore storage errors
  }
}

const LAYOUT_STORAGE_KEYS = [
  "utility.jsonDiff.split",
  "utility.jsonDiff.collapsed",
  "utility.servers.split",
  "utility.servers.collapsed",
  "utility.servers.selectedId",
  "utility.links.activeFolder",
] as const;

export function clearLayoutStorage(): void {
  for (const key of LAYOUT_STORAGE_KEYS) {
    writeStoredValue(key, null);
  }
}
