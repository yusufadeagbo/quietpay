/** SHA-256 of the files in circuits/setup. A unit test keeps these correct. */
export const CIRCUIT_HASHES = {
  "claim.wasm": "7678e9d295b2b01a9cd0e8f65bfd195fd84b96894ce528effd35f0599a45eb5f",
  "claim.zkey": "6306eb16480502d861992a0df49d37d92e15b7daa6f5ebe63b938040997e24e1",
  "shares.wasm": "d3ee73dac281d0de76de61fde8f44520d1c416fa5d67282354c4d9c2cfd58860",
  "shares.zkey": "e4c357a2fc04db88fbd0a37de743d073b3f6636880b126e751639d788edf3dcc"
} as const;

export interface CircuitFiles {
  wasm: Uint8Array;
  zkey: Uint8Array;
}

export class CircuitError extends Error {
  override name = "CircuitError";
}

async function download(name: keyof typeof CIRCUIT_HASHES): Promise<Uint8Array> {
  // The hash in the address stops an old copy from being used after an update.
  const url = new URL(`circuit/${name}?v=${CIRCUIT_HASHES[name].slice(0, 8)}`, document.baseURI);
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`answered ${response.status}`);
      const data = new Uint8Array(await response.arrayBuffer());
      const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
      const hash = Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
      if (hash !== CIRCUIT_HASHES[name]) throw new Error("arrived damaged");
      return data;
    } catch {
      if (attempt === 4) {
        throw new CircuitError(
          "Couldn't download what's needed to make your proof. Check your connection, or reload the page."
        );
      }
      await new Promise((resolve) => setTimeout(resolve, 800 * attempt));
    }
  }
}

/** "claim" is for contracts from before shares. */
export type CircuitName = "claim" | "shares";

const loading = new Map<CircuitName, Promise<CircuitFiles>>();

/** Downloads a circuit once, checking that it's complete and genuine. */
export function loadCircuit(name: CircuitName): Promise<CircuitFiles> {
  const started = loading.get(name);
  if (started) return started;
  const files = Promise.all([download(`${name}.wasm`), download(`${name}.zkey`)]).then(
    ([wasm, zkey]) => ({ wasm, zkey }),
    (error: unknown) => {
      loading.delete(name);
      throw error;
    }
  );
  loading.set(name, files);
  return files;
}
