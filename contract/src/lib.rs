#![no_std]

//! Quietpay pays a list of people the same amount each, without showing which
//! wallet belongs to whom.
//!
//! The sender publishes one *pay code* per person and locks the money here. To
//! get paid, someone proves in zero knowledge that they own one of the codes and
//! names the wallet to pay. The contract has no admin and can't be upgraded.

mod tree;

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype,
    crypto::bn254::{Bn254Fr, Bn254G1Affine, Bn254G2Affine},
    token::TokenClient,
    vec,
    xdr::ToXdr,
    Address, Bytes, BytesN, Env, String, Vec,
};

/// The circuit's tree has 8 levels.
pub const MAX_PEOPLE: u32 = 256;
/// One person would have no one to blend in with.
pub const MIN_PEOPLE: u32 = 2;
/// In bytes.
pub const MAX_NOTE: u32 = 80;
const MAX_DURATION: u64 = 90 * 24 * 60 * 60;
/// Ledgers close every 5 seconds or so. Counting 4 keeps data a little longer.
const SECONDS_PER_LEDGER: u64 = 4;
/// The size of the BN254 scalar field.
const FIELD_SIZE: [u8; 32] = [
    0x30, 0x64, 0x4e, 0x72, 0xe1, 0x31, 0xa0, 0x29, 0xb8, 0x50, 0x45, 0xb6, 0x81, 0x81, 0x58, 0x5d,
    0x28, 0x33, 0xe8, 0x48, 0x79, 0xb9, 0x70, 0x91, 0x43, 0xe1, 0xf5, 0x93, 0xf0, 0x00, 0x00, 0x01,
];
/// root, nullifier, payout and recipient, plus the constant term.
const VK_IC_LEN: u32 = 5;

/// Starts at 101 because token contracts use low numbers, and an error from the
/// token would otherwise look like one of these.
#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    PayoutNotFound = 101,
    BadPeopleCount = 102,
    BadAmount = 103,
    BadDeadline = 104,
    AlreadyClaimed = 105,
    InvalidProof = 106,
    PayoutClosed = 107,
    PayoutStillOpen = 108,
    NothingToRefund = 109,
    CodesNotSorted = 110,
    NoteTooLong = 111,
    InvalidCode = 112,
    BadRecipient = 113,
}

/// Groth16 verifying key, fixed when the contract is deployed.
#[contracttype]
#[derive(Clone)]
pub struct VerifyingKey {
    pub alpha: BytesN<64>,
    pub beta: BytesN<128>,
    pub gamma: BytesN<128>,
    pub delta: BytesN<128>,
    pub ic: Vec<BytesN<64>>,
}

#[contracttype]
#[derive(Clone)]
pub struct Proof {
    pub a: BytesN<64>,
    pub b: BytesN<128>,
    pub c: BytesN<64>,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Payout {
    pub sender: Address,
    pub token: Address,
    /// What each person gets.
    pub amount: i128,
    pub people: u32,
    pub claimed: u32,
    /// Root of the Merkle tree of pay codes.
    pub root: BytesN<32>,
    /// Unix time. Claims work before it, refunds from then on.
    pub deadline: u64,
    pub refunded: bool,
    /// What the payout is for. Public.
    pub note: String,
}

#[contracttype]
enum DataKey {
    Vk,
    LatestId,
    Payout(u32),
    Codes(u32),
    Claimed(u32, BytesN<32>),
}

#[contractevent(topics = ["quietpay", "created"])]
pub struct Created {
    #[topic]
    pub id: u32,
    pub people: u32,
    pub amount: i128,
}

#[contractevent(topics = ["quietpay", "claimed"])]
pub struct Claimed {
    #[topic]
    pub id: u32,
    pub nullifier: BytesN<32>,
    pub recipient: Address,
}

#[contractevent(topics = ["quietpay", "refunded"])]
pub struct Refunded {
    #[topic]
    pub id: u32,
    pub amount: i128,
}

#[contract]
pub struct Quietpay;

#[contractimpl]
impl Quietpay {
    pub fn __constructor(env: Env, vk: VerifyingKey) {
        assert!(vk.ic.len() == VK_IC_LEN, "wrong verifying key");
        env.storage().instance().set(&DataKey::Vk, &vk);
    }

    /// Locks `amount` for each of `codes` and returns the payout's id.
    ///
    /// The contract builds the Merkle root itself, so a payout that exists can
    /// always be claimed by everyone on its list.
    pub fn create(
        env: Env,
        sender: Address,
        token: Address,
        amount: i128,
        codes: Vec<BytesN<32>>,
        deadline: u64,
        note: String,
    ) -> Result<u32, Error> {
        sender.require_auth();

        let people = codes.len();
        if !(MIN_PEOPLE..=MAX_PEOPLE).contains(&people) {
            return Err(Error::BadPeopleCount);
        }
        if amount <= 0 {
            return Err(Error::BadAmount);
        }
        let total = amount.checked_mul(people as i128).ok_or(Error::BadAmount)?;
        let now = env.ledger().timestamp();
        if deadline <= now || deadline - now > MAX_DURATION {
            return Err(Error::BadDeadline);
        }
        if note.len() > MAX_NOTE {
            return Err(Error::NoteTooLong);
        }
        // Codes must be in ascending order. That makes duplicates easy to spot
        // (they could only be claimed once) and hides the order of the list.
        for i in 1..people {
            if codes.get_unchecked(i - 1) >= codes.get_unchecked(i) {
                return Err(Error::CodesNotSorted);
            }
        }
        // Sorted, so the ends are enough. Zero marks an empty place in the tree,
        // and anything from the field size up is another code written differently.
        if codes.first_unchecked() == BytesN::from_array(&env, &[0; 32])
            || codes.last_unchecked() >= BytesN::from_array(&env, &FIELD_SIZE)
        {
            return Err(Error::InvalidCode);
        }
        let root = tree::root(&env, &codes);

        let id = Self::latest(env.clone()) + 1;
        env.storage().instance().set(&DataKey::LatestId, &id);
        let payout = Payout {
            sender: sender.clone(),
            token: token.clone(),
            amount,
            people,
            claimed: 0,
            root,
            deadline,
            refunded: false,
            note,
        };
        let storage = env.storage().persistent();
        storage.set(&DataKey::Payout(id), &payout);
        storage.set(&DataKey::Codes(id), &codes);
        keep_until(&env, &DataKey::Payout(id), deadline);
        keep_until(&env, &DataKey::Codes(id), deadline);
        let ledgers = ledgers_until(&env, deadline);
        env.storage().instance().extend_ttl(ledgers, ledgers);

        TokenClient::new(&env, &token).transfer(&sender, env.current_contract_address(), &total);
        Created { id, people, amount }.publish(&env);
        Ok(id)
    }

    /// Pays `recipient` one share. Anyone may submit this, because the proof only
    /// works for the recipient it names. A new wallet needs no money for fees.
    pub fn claim(
        env: Env,
        id: u32,
        recipient: Address,
        nullifier: BytesN<32>,
        proof: Proof,
    ) -> Result<(), Error> {
        let mut payout = load(&env, id)?;
        if env.ledger().timestamp() >= payout.deadline {
            return Err(Error::PayoutClosed);
        }
        // The money would come straight back and be stuck here.
        if recipient == env.current_contract_address() {
            return Err(Error::BadRecipient);
        }

        // Store and compare the reduced value. Otherwise `nullifier + r` would
        // pass as a different claim by the same person.
        let nullifier_fr = Bn254Fr::from_bytes(nullifier);
        let nullifier = nullifier_fr.to_bytes();
        let key = DataKey::Claimed(id, nullifier.clone());
        if env.storage().persistent().has(&key) {
            return Err(Error::AlreadyClaimed);
        }

        let inputs = vec![
            &env,
            Bn254Fr::from_bytes(payout.root.clone()),
            nullifier_fr,
            Bn254Fr::from_bytes(Self::payout_input(env.clone(), id)),
            Bn254Fr::from_bytes(to_field(&env, &recipient.clone().to_xdr(&env))),
        ];
        if !verify(&env, &proof, inputs) {
            return Err(Error::InvalidProof);
        }

        payout.claimed += 1;
        env.storage().persistent().set(&key, &true);
        keep_until(&env, &key, payout.deadline);
        env.storage()
            .persistent()
            .set(&DataKey::Payout(id), &payout);

        TokenClient::new(&env, &payout.token).transfer(
            &env.current_contract_address(),
            &recipient,
            &payout.amount,
        );
        Claimed {
            id,
            nullifier,
            recipient,
        }
        .publish(&env);
        Ok(())
    }

    /// Returns unclaimed money to the sender after the deadline. Anyone may
    /// call it.
    pub fn refund(env: Env, id: u32) -> Result<i128, Error> {
        let mut payout = load(&env, id)?;
        if env.ledger().timestamp() < payout.deadline {
            return Err(Error::PayoutStillOpen);
        }
        let left = payout.amount * (payout.people - payout.claimed) as i128;
        if payout.refunded || left == 0 {
            return Err(Error::NothingToRefund);
        }

        payout.refunded = true;
        env.storage()
            .persistent()
            .set(&DataKey::Payout(id), &payout);
        TokenClient::new(&env, &payout.token).transfer(
            &env.current_contract_address(),
            &payout.sender,
            &left,
        );
        Refunded { id, amount: left }.publish(&env);
        Ok(left)
    }

    /// The newest payout's id, or 0 if there are none. Ids count up from 1.
    pub fn latest(env: Env) -> u32 {
        env.storage()
            .instance()
            .get(&DataKey::LatestId)
            .unwrap_or(0)
    }

    pub fn payout(env: Env, id: u32) -> Result<Payout, Error> {
        load(&env, id)
    }

    /// The pay codes in a payout, needed to build a proof.
    pub fn codes(env: Env, id: u32) -> Result<Vec<BytesN<32>>, Error> {
        env.storage()
            .persistent()
            .get(&DataKey::Codes(id))
            .ok_or(Error::PayoutNotFound)
    }

    pub fn is_claimed(env: Env, id: u32, nullifier: BytesN<32>) -> bool {
        let nullifier = Bn254Fr::from_bytes(nullifier).to_bytes();
        env.storage()
            .persistent()
            .has(&DataKey::Claimed(id, nullifier))
    }

    /// The circuit's `payout` input. It covers this contract's address, so a
    /// proof can't be reused in another deployment.
    pub fn payout_input(env: Env, id: u32) -> BytesN<32> {
        let mut bytes = env.current_contract_address().to_xdr(&env);
        bytes.extend_from_array(&id.to_be_bytes());
        to_field(&env, &bytes)
    }
}

fn load(env: &Env, id: u32) -> Result<Payout, Error> {
    env.storage()
        .persistent()
        .get(&DataKey::Payout(id))
        .ok_or(Error::PayoutNotFound)
}

fn ledgers_until(env: &Env, deadline: u64) -> u32 {
    let seconds = deadline.saturating_sub(env.ledger().timestamp());
    // A week more than needed, so the refund is easy to make in time.
    let ledgers = (seconds + 7 * 24 * 60 * 60) / SECONDS_PER_LEDGER;
    (ledgers as u32).min(env.storage().max_ttl())
}

fn keep_until(env: &Env, key: &DataKey, deadline: u64) {
    let ledgers = ledgers_until(env, deadline);
    env.storage().persistent().extend_ttl(key, ledgers, ledgers);
}

/// sha256 with the top three bits cleared, so it always fits the BN254 field.
fn to_field(env: &Env, bytes: &Bytes) -> BytesN<32> {
    let mut hash = env.crypto().sha256(bytes).to_array();
    hash[0] &= 0x1f;
    BytesN::from_array(env, &hash)
}

/// The Groth16 check: e(A, B) = e(alpha, beta) * e(inputs, gamma) * e(C, delta).
fn verify(env: &Env, proof: &Proof, inputs: Vec<Bn254Fr>) -> bool {
    let vk: VerifyingKey = env.storage().instance().get(&DataKey::Vk).unwrap();
    let bn254 = env.crypto().bn254();

    let mut points = Vec::new(env);
    for i in 1..VK_IC_LEN {
        points.push_back(Bn254G1Affine::from_bytes(vk.ic.get_unchecked(i)));
    }
    let combined = Bn254G1Affine::from_bytes(vk.ic.get_unchecked(0)) + bn254.g1_msm(points, inputs);

    bn254.pairing_check(
        vec![
            env,
            Bn254G1Affine::from_bytes(proof.a.clone()),
            -Bn254G1Affine::from_bytes(vk.alpha),
            -combined,
            -Bn254G1Affine::from_bytes(proof.c.clone()),
        ],
        vec![
            env,
            Bn254G2Affine::from_bytes(proof.b.clone()),
            Bn254G2Affine::from_bytes(vk.beta),
            Bn254G2Affine::from_bytes(vk.gamma),
            Bn254G2Affine::from_bytes(vk.delta),
        ],
    )
}

#[cfg(test)]
mod tests;
