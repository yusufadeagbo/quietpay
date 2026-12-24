import { joinBytes32 } from "./field.ts";

interface SnarkjsKey {
  vk_alpha_1: string[];
  vk_beta_2: string[][];
  vk_gamma_2: string[][];
  vk_delta_2: string[][];
  IC: string[][];
}

export interface EncodedKey {
  alpha: Uint8Array;
  beta: Uint8Array;
  gamma: Uint8Array;
  delta: Uint8Array;
  ic: Uint8Array[];
}

const g1 = (p: string[]) => joinBytes32(p[0], p[1]);
const g2 = (p: string[][]) => joinBytes32(p[0][1], p[0][0], p[1][1], p[1][0]);

/** snarkjs's verification_key.json in the bytes the contract stores. */
export function encodeVerifyingKey(key: SnarkjsKey): EncodedKey {
  return {
    alpha: g1(key.vk_alpha_1),
    beta: g2(key.vk_beta_2),
    gamma: g2(key.vk_gamma_2),
    delta: g2(key.vk_delta_2),
    ic: key.IC.map(g1)
  };
}
