extern crate std;

use super::*;
use soroban_sdk::{
    testutils::{Address as _, Ledger as _, MockAuth, MockAuthInvoke},
    token::StellarAssetClient,
    IntoVal,
};

#[rustfmt::skip]
#[path = "fixtures.rs"]
mod fixtures;
use fixtures::*;

const AMOUNT: i128 = 50_0000000;
const NOW: u64 = 1_800_000_000;
const DAY: u64 = 24 * 60 * 60;

struct Setup {
    env: Env,
    client: QuietpayClient<'static>,
    token: TokenClient<'static>,
    sender: Address,
}

fn setup() -> Setup {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().with_mut(|ledger| ledger.timestamp = NOW);

    let vk = VerifyingKey {
        alpha: BytesN::from_array(&env, &ALPHA),
        beta: BytesN::from_array(&env, &BETA),
        gamma: BytesN::from_array(&env, &GAMMA),
        delta: BytesN::from_array(&env, &DELTA),
        ic: Vec::from_iter(&env, IC.iter().map(|p| BytesN::from_array(&env, p))),
    };
    // Proofs only work for the contract address they were made for.
    let id = Address::from_str(&env, CONTRACT);
    env.register_at(&id, Quietpay, (vk,));

    let asset = env.register_stellar_asset_contract_v2(Address::generate(&env));
    let sender = Address::generate(&env);
    StellarAssetClient::new(&env, &asset.address()).mint(&sender, &(10 * AMOUNT));

    Setup {
        client: QuietpayClient::new(&env, &id),
        token: TokenClient::new(&env, &asset.address()),
        sender,
        env,
    }
}

impl Setup {
    fn codes(&self) -> Vec<BytesN<32>> {
        Vec::from_iter(
            &self.env,
            CODES.iter().map(|code| BytesN::from_array(&self.env, code)),
        )
    }

    fn note(&self) -> String {
        String::from_str(&self.env, "December prizes")
    }

    fn root(&self) -> BytesN<32> {
        BytesN::from_array(&self.env, &ROOT)
    }

    fn try_create(
        &self,
        amount: i128,
        codes: &Vec<BytesN<32>>,
        deadline: u64,
    ) -> Result<u32, Error> {
        self.client
            .try_create(
                &self.sender,
                &self.token.address,
                &amount,
                codes,
                &deadline,
                &self.note(),
            )
            .map(|id| id.unwrap())
            .map_err(|error| error.unwrap())
    }

    /// Three people, one day.
    fn create(&self) -> u32 {
        self.try_create(AMOUNT, &self.codes(), NOW + DAY).unwrap()
    }

    fn wallet(&self, address: &str) -> Address {
        Address::from_str(&self.env, address)
    }

    fn proof(&self, a: &[u8; 64], b: &[u8; 128], c: &[u8; 64]) -> Proof {
        Proof {
            a: BytesN::from_array(&self.env, a),
            b: BytesN::from_array(&self.env, b),
            c: BytesN::from_array(&self.env, c),
        }
    }

    fn claim(
        &self,
        id: u32,
        wallet: &str,
        nullifier: &[u8; 32],
        proof: &Proof,
    ) -> Result<(), Error> {
        self.client
            .try_claim(
                &id,
                &self.wallet(wallet),
                &BytesN::from_array(&self.env, nullifier),
                proof,
            )
            .map(|ok| ok.unwrap())
            .map_err(|error| error.unwrap())
    }

    fn first(&self) -> Proof {
        self.proof(&FIRST_A, &FIRST_B, &FIRST_C)
    }

    fn set_time(&self, timestamp: u64) {
        self.env
            .ledger()
            .with_mut(|ledger| ledger.timestamp = timestamp);
    }
}

#[test]
fn create_locks_the_full_amount() {
    let s = setup();
    let id = s.create();

    assert_eq!(id, 1);
    assert_eq!(s.token.balance(&s.client.address), 3 * AMOUNT);
    assert_eq!(s.token.balance(&s.sender), 7 * AMOUNT);
    assert_eq!(s.client.codes(&id), s.codes());
    let payout = s.client.payout(&id);
    assert_eq!((payout.people, payout.claimed), (3, 0));
    assert_eq!(payout.note, s.note());
    assert_eq!(s.client.latest(), 1);
    assert_eq!(s.create(), 2);
    assert_eq!(s.client.latest(), 2);
}

#[test]
fn everyone_can_claim_once() {
    let s = setup();
    let id = s.create();

    assert_eq!(s.claim(id, WALLET_1, &FIRST_NULLIFIER, &s.first()), Ok(()));
    let second = s.proof(&SECOND_A, &SECOND_B, &SECOND_C);
    assert_eq!(s.claim(id, WALLET_2, &SECOND_NULLIFIER, &second), Ok(()));
    let third = s.proof(&THIRD_A, &THIRD_B, &THIRD_C);
    assert_eq!(s.claim(id, WALLET_2, &THIRD_NULLIFIER, &third), Ok(()));

    assert_eq!(s.token.balance(&s.wallet(WALLET_1)), AMOUNT);
    assert_eq!(s.token.balance(&s.wallet(WALLET_2)), 2 * AMOUNT);
    assert_eq!(s.token.balance(&s.client.address), 0);
    assert_eq!(s.client.payout(&id).claimed, 3);
}

#[test]
fn claim_needs_no_authorization() {
    let s = setup();
    let id = s.create();
    s.env.set_auths(&[]);
    assert_eq!(s.claim(id, WALLET_1, &FIRST_NULLIFIER, &s.first()), Ok(()));
}

#[test]
fn second_claim_is_rejected_even_with_a_new_proof_and_wallet() {
    let s = setup();
    let id = s.create();
    assert_eq!(s.claim(id, WALLET_1, &FIRST_NULLIFIER, &s.first()), Ok(()));

    assert_eq!(FIRST_NULLIFIER, FIRST_AGAIN_NULLIFIER);
    let again = s.proof(&FIRST_AGAIN_A, &FIRST_AGAIN_B, &FIRST_AGAIN_C);
    assert_eq!(
        s.claim(id, WALLET_2, &FIRST_AGAIN_NULLIFIER, &again),
        Err(Error::AlreadyClaimed)
    );
    assert!(s
        .client
        .is_claimed(&id, &BytesN::from_array(&s.env, &FIRST_NULLIFIER)));
}

#[test]
fn altered_proof_or_nullifier_does_not_pay_twice() {
    // Each one is valid by itself, so only the claim record stops it.
    for (a, b, nullifier) in [
        (ALTERED_A, ALTERED_B, FIRST_NULLIFIER),
        (FIRST_A, FIRST_B, ALIASED_NULLIFIER),
    ] {
        let fresh = setup();
        let id = fresh.create();
        let proof = fresh.proof(&a, &b, &FIRST_C);
        assert_eq!(fresh.claim(id, WALLET_1, &nullifier, &proof), Ok(()));

        let used = setup();
        let id = used.create();
        assert_eq!(
            used.claim(id, WALLET_1, &FIRST_NULLIFIER, &used.first()),
            Ok(())
        );
        assert_eq!(
            used.claim(id, WALLET_1, &nullifier, &proof_in(&used, &a, &b)),
            Err(Error::AlreadyClaimed)
        );
    }
}

fn proof_in(s: &Setup, a: &[u8; 64], b: &[u8; 128]) -> Proof {
    s.proof(a, b, &FIRST_C)
}

#[test]
fn copied_proof_cannot_be_redirected() {
    let s = setup();
    let id = s.create();
    assert_eq!(
        s.claim(id, WALLET_2, &FIRST_NULLIFIER, &s.first()),
        Err(Error::InvalidProof)
    );
    // The failed attempt didn't use up the real claim.
    assert_eq!(s.claim(id, WALLET_1, &FIRST_NULLIFIER, &s.first()), Ok(()));
}

#[test]
fn proof_does_not_work_for_another_payout_or_nullifier() {
    let s = setup();
    s.create();
    let other = s.create();
    assert_eq!(
        s.claim(other, WALLET_1, &FIRST_NULLIFIER, &s.first()),
        Err(Error::InvalidProof)
    );
    assert_eq!(
        s.claim(1, WALLET_1, &SECOND_NULLIFIER, &s.first()),
        Err(Error::InvalidProof)
    );
}

#[test]
fn proof_does_not_work_for_another_list() {
    let s = setup();
    let id = s
        .try_create(AMOUNT, &s.codes().slice(0..2), NOW + DAY)
        .unwrap();
    assert_ne!(s.client.payout(&id).root, s.root());
    assert_eq!(
        s.claim(id, WALLET_1, &FIRST_NULLIFIER, &s.first()),
        Err(Error::InvalidProof)
    );
}

/// A list that isn't real pay codes, but is in order.
fn numbered_codes(env: &Env, count: u32) -> Vec<BytesN<32>> {
    let mut codes = Vec::new(env);
    for i in 1..=count {
        let mut code = [0; 32];
        code[28..].copy_from_slice(&i.to_be_bytes());
        codes.push_back(BytesN::from_array(env, &code));
    }
    codes
}

#[test]
fn the_contract_builds_the_same_tree_as_the_app() {
    let s = setup();
    assert_eq!(s.client.payout(&s.create()).root, s.root());
    for (count, root) in ROOTS {
        s.env.cost_estimate().budget().reset_unlimited();
        let id = s
            .try_create(1, &numbered_codes(&s.env, count), NOW + DAY)
            .unwrap();
        // The network allows 400 million per transaction. This leaves room for
        // the overhead of running as Wasm, which isn't counted here.
        assert!(s.env.cost_estimate().budget().cpu_instruction_cost() < 300_000_000);
        assert_eq!(
            s.client.payout(&id).root,
            BytesN::from_array(&s.env, &root),
            "{count} people"
        );
    }
}

#[test]
fn codes_outside_the_field_are_rejected() {
    let s = setup();
    let with = |code: [u8; 32], first: bool| {
        let mut codes = s.codes();
        let code = BytesN::from_array(&s.env, &code);
        if first {
            codes.push_front(code);
        } else {
            codes.push_back(code);
        }
        s.try_create(1, &codes, NOW + DAY)
    };
    let mut largest = FIELD_SIZE;
    largest[31] = 0;

    assert_eq!(with([0; 32], true), Err(Error::InvalidCode));
    assert_eq!(with(FIELD_SIZE, false), Err(Error::InvalidCode));
    assert_eq!(with([0xff; 32], false), Err(Error::InvalidCode));
    assert!(with(largest, false).is_ok());
}

#[test]
fn money_cannot_be_claimed_into_the_contract_itself() {
    let s = setup();
    let id = s.create();
    assert_eq!(
        s.claim(id, CONTRACT, &FIRST_NULLIFIER, &s.first()),
        Err(Error::BadRecipient)
    );
    assert_eq!(s.client.payout(&id).claimed, 0);
}

#[test]
fn claims_close_and_refunds_open_at_the_deadline() {
    let s = setup();
    let id = s.create();
    assert_eq!(s.claim(id, WALLET_1, &FIRST_NULLIFIER, &s.first()), Ok(()));

    s.set_time(NOW + DAY - 1);
    assert_eq!(s.client.try_refund(&id), Err(Ok(Error::PayoutStillOpen)));

    s.set_time(NOW + DAY);
    let second = s.proof(&SECOND_A, &SECOND_B, &SECOND_C);
    assert_eq!(
        s.claim(id, WALLET_2, &SECOND_NULLIFIER, &second),
        Err(Error::PayoutClosed)
    );
    assert_eq!(s.client.refund(&id), 2 * AMOUNT);
    assert_eq!(s.token.balance(&s.sender), 9 * AMOUNT);
    assert_eq!(s.client.try_refund(&id), Err(Ok(Error::NothingToRefund)));
}

#[test]
fn a_refund_only_takes_its_own_payout() {
    let s = setup();
    let first = s.create();
    s.try_create(AMOUNT, &s.codes(), NOW + 10 * DAY).unwrap();
    s.set_time(NOW + DAY);
    s.client.refund(&first);
    assert_eq!(s.token.balance(&s.client.address), 3 * AMOUNT);
}

#[test]
fn create_rejects_bad_input() {
    let s = setup();
    let codes = s.codes();
    let end = NOW + DAY;

    assert_eq!(s.try_create(0, &codes, end), Err(Error::BadAmount));
    assert_eq!(s.try_create(-1, &codes, end), Err(Error::BadAmount));
    assert_eq!(s.try_create(i128::MAX, &codes, end), Err(Error::BadAmount));
    assert_eq!(s.try_create(AMOUNT, &codes, NOW), Err(Error::BadDeadline));
    assert_eq!(
        s.try_create(AMOUNT, &codes, NOW + 91 * DAY),
        Err(Error::BadDeadline)
    );
    assert_eq!(
        s.try_create(AMOUNT, &codes.slice(0..1), end),
        Err(Error::BadPeopleCount)
    );

    let many = numbered_codes(&s.env, MAX_PEOPLE + 1);
    assert_eq!(s.try_create(1, &many, end), Err(Error::BadPeopleCount));

    let mut twice = codes.clone();
    twice.push_back(codes.last_unchecked());
    assert_eq!(
        s.try_create(AMOUNT, &twice, end),
        Err(Error::CodesNotSorted)
    );
}

#[test]
fn unknown_payout_is_reported() {
    let s = setup();
    assert!(matches!(
        s.client.try_payout(&9),
        Err(Ok(Error::PayoutNotFound))
    ));
    assert_eq!(
        s.claim(9, WALLET_1, &FIRST_NULLIFIER, &s.first()),
        Err(Error::PayoutNotFound)
    );
}

#[test]
#[should_panic(expected = "Unauthorized")]
fn create_needs_the_senders_authorization() {
    let s = setup();
    let attacker = Address::generate(&s.env);
    let args = (
        s.sender.clone(),
        s.token.address.clone(),
        AMOUNT,
        s.codes(),
        NOW + DAY,
        s.note(),
    );
    s.client
        .mock_auths(&[MockAuth {
            address: &attacker,
            invoke: &MockAuthInvoke {
                contract: &s.client.address,
                fn_name: "create",
                args: args.clone().into_val(&s.env),
                sub_invokes: &[],
            },
        }])
        .create(&args.0, &args.1, &args.2, &args.3, &args.4, &args.5);
}

#[test]
fn note_length_is_limited() {
    let s = setup();
    let create = |length: usize| {
        s.client.try_create(
            &s.sender,
            &s.token.address,
            &AMOUNT,
            &s.codes(),
            &(NOW + DAY),
            &String::from_str(&s.env, &"n".repeat(length)),
        )
    };
    assert!(create(80).is_ok());
    assert_eq!(create(81), Err(Ok(Error::NoteTooLong)));
}

#[test]
fn a_payout_the_sender_cannot_afford_changes_nothing() {
    let s = setup();
    let result = s.client.try_create(
        &s.sender,
        &s.token.address,
        &(4 * AMOUNT),
        &s.codes(),
        &(NOW + DAY),
        &s.note(),
    );
    assert!(result.is_err());
    assert_eq!(s.client.latest(), 0);
    assert_eq!(s.token.balance(&s.sender), 10 * AMOUNT);
}

/// Plays random moves, good and bad, and checks after each one that the money
/// adds up: the contract holds exactly what open payouts still owe, and nothing
/// is created, lost or paid twice.
#[test]
fn money_always_adds_up() {
    for seed in 1..=60u64 {
        let s = setup();
        let mut random = seed;
        // xorshift, so a failure can be repeated from its seed.
        let mut pick = |limit: u64| {
            random ^= random << 13;
            random ^= random >> 7;
            random ^= random << 17;
            random % limit
        };
        let proofs = [
            (WALLET_1, FIRST_NULLIFIER, s.first()),
            (
                WALLET_2,
                FIRST_AGAIN_NULLIFIER,
                s.proof(&FIRST_AGAIN_A, &FIRST_AGAIN_B, &FIRST_AGAIN_C),
            ),
            (
                WALLET_2,
                SECOND_NULLIFIER,
                s.proof(&SECOND_A, &SECOND_B, &SECOND_C),
            ),
            (
                WALLET_2,
                THIRD_NULLIFIER,
                s.proof(&THIRD_A, &THIRD_B, &THIRD_C),
            ),
        ];
        let mut now = NOW;
        let mut paid = 0;

        for step in 0..25 {
            match pick(8) {
                0 | 1 => {
                    let codes = s.codes().slice(0..2 + pick(2) as u32);
                    let deadline = now + DAY * (1 + pick(3));
                    // Fails without a trace once the sender runs out of money.
                    let _ = s.client.try_create(
                        &s.sender,
                        &s.token.address,
                        &(AMOUNT / 2),
                        &codes,
                        &deadline,
                        &s.note(),
                    );
                }
                2 => {
                    now += DAY / 2 * pick(3);
                    s.set_time(now);
                }
                3 => {
                    let _ = s.client.try_refund(&(1 + pick(4) as u32));
                }
                _ => {
                    // Any proof, for any payout, to either wallet.
                    let (_, nullifier, proof) = &proofs[pick(4) as usize];
                    let wallet = [WALLET_1, WALLET_2][pick(2) as usize];
                    let id = 1 + pick(3) as u32;
                    if s.claim(id, wallet, nullifier, proof).is_ok() {
                        paid += s.client.payout(&id).amount;
                    }
                }
            }

            let mut owed = 0;
            for id in 1..=s.client.latest() {
                let payout = s.client.payout(&id);
                assert!(payout.claimed <= payout.people);
                if !payout.refunded {
                    owed += payout.amount * (payout.people - payout.claimed) as i128;
                }
            }
            let held = s.token.balance(&s.client.address);
            let wallets =
                s.token.balance(&s.wallet(WALLET_1)) + s.token.balance(&s.wallet(WALLET_2));
            assert_eq!(held, owed, "seed {seed}, step {step}");
            assert_eq!(wallets, paid, "seed {seed}, step {step}");
            assert_eq!(
                held + wallets + s.token.balance(&s.sender),
                10 * AMOUNT,
                "seed {seed}, step {step}"
            );
        }
    }
}
