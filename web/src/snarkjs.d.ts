declare module "snarkjs" {
  export interface Groth16Proof {
    pi_a: string[];
    pi_b: string[][];
    pi_c: string[];
  }

  export const groth16: {
    fullProve(
      input: Record<string, string | string[]>,
      wasm: string,
      zkey: string
    ): Promise<{ proof: Groth16Proof; publicSignals: string[] }>;
  };
}
