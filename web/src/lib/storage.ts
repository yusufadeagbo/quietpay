// localStorage can be blocked, full or cleared at any time. Everything goes
// through here, so the app keeps working and can warn that nothing will last.
const memory = new Map<string, string>();
let working = true;

/** False once the browser has refused to save something. */
export const storageWorks = () => working;

export function read(key: string): string | undefined {
  // What couldn't be saved is newer than what's on disk.
  const unsaved = memory.get(key);
  if (unsaved !== undefined) return unsaved;
  try {
    return localStorage.getItem(key) ?? undefined;
  } catch {
    working = false;
    return undefined;
  }
}

export function write(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
    memory.delete(key);
  } catch {
    working = false;
    memory.set(key, value);
  }
}

export function remove(key: string): void {
  memory.delete(key);
  try {
    localStorage.removeItem(key);
  } catch {
    working = false;
  }
}

/** Reads JSON, treating anything damaged or unexpected as missing. */
export function readJson<T>(key: string, isValid: (value: unknown) => value is T): T | undefined {
  try {
    const value: unknown = JSON.parse(read(key) ?? "null");
    return isValid(value) ? value : undefined;
  } catch {
    return undefined;
  }
}
