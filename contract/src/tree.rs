//! The Merkle tree of pay codes and their shares, hashed the same way as in the circuit.

use soroban_sdk::{vec, BytesN, Env, Symbol, Vec, U256};

#[rustfmt::skip]
#[path = "poseidon_constants.rs"]
mod constants;
use constants::{EMPTY, MDS, ROUNDS, ROUND_CONSTANTS};

const FULL_ROUNDS: u32 = 8;
const PARTIAL_ROUNDS: u32 = ROUNDS as u32 - FULL_ROUNDS;

/// circomlib's Poseidon for two inputs. The tables are loaded once and reused
/// for the whole tree.
struct Hasher<'a> {
    env: &'a Env,
    field: Symbol,
    mds: Vec<Vec<U256>>,
    round_constants: Vec<Vec<U256>>,
}

fn number(env: &Env, bytes: &[u8; 32]) -> U256 {
    U256::from_be_bytes(env, BytesN::from_array(env, bytes).as_ref())
}

fn table(env: &Env, rows: &[[[u8; 32]; 3]]) -> Vec<Vec<U256>> {
    let mut out = Vec::new(env);
    for [a, b, c] in rows {
        out.push_back(vec![env, number(env, a), number(env, b), number(env, c)]);
    }
    out
}

impl<'a> Hasher<'a> {
    fn new(env: &'a Env) -> Self {
        Self {
            env,
            field: Symbol::new(env, "BN254"),
            mds: table(env, &MDS),
            round_constants: table(env, &ROUND_CONSTANTS),
        }
    }

    fn pair(&self, left: U256, right: U256) -> U256 {
        self.env
            .crypto_hazmat()
            .poseidon_permutation(
                &vec![self.env, U256::from_u32(self.env, 0), left, right],
                self.field.clone(),
                3,
                5,
                FULL_ROUNDS,
                PARTIAL_ROUNDS,
                &self.mds,
                &self.round_constants,
            )
            .get_unchecked(0)
    }
}

/// The root of the tree, with each code next to its number of shares at the
/// bottom, starting on the left, and empty places on the right.
/// Whole empty branches use hashes worked out in advance.
pub fn root(env: &Env, codes: &Vec<BytesN<32>>, shares: &Vec<u32>) -> BytesN<32> {
    let hasher = Hasher::new(env);
    let mut row = Vec::new(env);
    for (code, count) in codes.iter().zip(shares.iter()) {
        row.push_back(U256::from_be_bytes(env, code.as_ref()));
        row.push_back(U256::from_u32(env, count));
    }
    for empty in &EMPTY {
        let mut next = Vec::new(env);
        for i in (0..row.len()).step_by(2) {
            let right = row.get(i + 1).unwrap_or_else(|| number(env, empty));
            next.push_back(hasher.pair(row.get_unchecked(i), right));
        }
        row = next;
    }
    row.get_unchecked(0).to_be_bytes().try_into().unwrap()
}
