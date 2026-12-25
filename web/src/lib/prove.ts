import type { Groth16Proof } from "snarkjs";

import type { CircuitFiles } from "./circuit.ts";
import {
  joinBytes32,
  merklePath,
  nullifierFor,
  payCode,
  payoutInput,
  recipientInput,
  toBytes32
} from "./field.ts";

export interface ClaimProof {
  nullifier: Uint8Array;
  a: Uint8Array;
  b: Uint8Array;
  c: Uint8Array;
}

export interface ClaimRequest {
  secret: bigint;
  codes: bigint[];
  /** The root stored in the contract. */
  root: bigint;
  contractId: string;
  payoutId: number;
  recipient: string;
}

/** snarkjs coordinates in the byte order Stellar expects. */
export function encodeProof(proof: Groth16Proof): Omit<ClaimProof, "nullifier"> {
  const { pi_a: a, pi_b: b, pi_c: c } = proof;
  return {
    a: joinBytes32(a[0], a[1]),
    b: joinBytes32(b[0][1], b[0][0], b[1][1], b[1][0]),
    c: joinBytes32(c[0], c[1])
  };
}

/** Proves a claim on this device. The secret is never sent anywhere. */
export async function proveClaim(
  request: ClaimRequest,
  files: CircuitFiles
): Promise<ClaimProof> {
  const { secret, codes, contractId, payoutId, recipient } = request;
  const path = merklePath(codes, payCode(secret));
  if (!path) throw new Error("Your pay code isn't in this payout.");
  if (path.root !== request.root) {
    throw new Error("This payout was set up incorrectly, so nobody can claim from it.");
  }

  const payout = await payoutInput(contractId, payoutId);
  const nullifier = nullifierFor(secret, payout);
  const { groth16 } = await import("snarkjs");
  const input = {
    secret: secret.toString(),
    siblings: path.siblings.map(String),
    sides: path.sides.map(String),
    root: path.root.toString(),
    nullifier: nullifier.toString(),
    payout: payout.toString(),
    recipient: (await recipientInput(recipient)).toString()
  };
  const { proof } = await groth16.fullProve(input, files.wasm, files.zkey).catch(() => {
    throw new Error(
      "This device couldn't make the proof. Close other tabs and try again, or use another device."
    );
  });
  return { nullifier: toBytes32(nullifier), ...encodeProof(proof) };
}
