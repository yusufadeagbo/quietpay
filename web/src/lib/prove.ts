import type { Groth16Proof } from "snarkjs";

import type { CircuitFiles } from "./circuit.ts";
import {
  joinBytes32,
  merklePath,
  type MerklePath,
  nullifierFor,
  payCode,
  payoutInput,
  recipientInput,
  toBytes32
} from "./field.ts";

/** A Groth16 proof as the contract takes it. */
export interface Proof {
  a: Uint8Array;
  b: Uint8Array;
  c: Uint8Array;
}

/** For contracts from before shares. */
export interface ClaimProof extends Proof {
  nullifier: Uint8Array;
}

export interface SharesProof extends Proof {
  /** One for each share taken. */
  nullifiers: Uint8Array[];
}

export type AnyProof = ClaimProof | SharesProof;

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
export function encodeProof(proof: Groth16Proof): Proof {
  const { pi_a: a, pi_b: b, pi_c: c } = proof;
  return {
    a: joinBytes32(a[0], a[1]),
    b: joinBytes32(b[0][1], b[0][0], b[1][1], b[1][0]),
    c: joinBytes32(c[0], c[1])
  };
}

/** Runs a circuit on this device. */
export async function runCircuit(
  inputs: Record<string, string | string[]>,
  files: CircuitFiles
): Promise<Proof> {
  const { groth16 } = await import("snarkjs");
  const { proof } = await groth16.fullProve(inputs, files.wasm, files.zkey).catch(() => {
    throw new Error(
      "This device couldn't make the proof. Close other tabs and try again, or use another device."
    );
  });
  return encodeProof(proof);
}

/** The first circuit. Claims and receipts give its last three inputs different meanings. */
export function proveInputs(
  secret: bigint,
  path: MerklePath,
  inputs: { nullifier: bigint; payout: bigint; recipient: bigint },
  files: CircuitFiles
): Promise<Proof> {
  return runCircuit(
    {
      secret: secret.toString(),
      siblings: path.siblings.map(String),
      sides: path.sides.map(String),
      root: path.root.toString(),
      nullifier: inputs.nullifier.toString(),
      payout: inputs.payout.toString(),
      recipient: inputs.recipient.toString()
    },
    files
  );
}

/** Proves a claim on this device. The secret is never sent anywhere. */
export async function proveClaim(
  request: ClaimRequest,
  files: CircuitFiles
): Promise<ClaimProof> {
  const { secret, codes, contractId, payoutId } = request;
  const path = merklePath(codes, payCode(secret));
  if (!path) throw new Error("Your pay code isn't in this payout.");
  if (path.root !== request.root) {
    throw new Error("This payout was set up incorrectly, so nobody can claim from it.");
  }
  const payout = await payoutInput(contractId, payoutId);
  const recipient = await recipientInput(request.recipient);
  const nullifier = nullifierFor(secret, payout);
  const proof = await proveInputs(secret, path, { nullifier, payout, recipient }, files);
  return { nullifier: toBytes32(nullifier), ...proof };
}
