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

const SHARE: i128 = 50_0000000;
/// What the sender starts with.
const MONEY: i128 = 40 * SHARE;
/// The three people have 3, 1 and 12 shares.
const ALL_SHARES: u32 = 16;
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
    StellarAssetClient::new(&env, &asset.address()).mint(&sender, &MONEY);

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

    fn shares(&self) -> Vec<u32> {
        Vec::from_iter(&self.env, SHARES)
    }

    fn note(&self) -> String {
        String::from_str(&self.env, "December prizes")
    }

    fn root(&self) -> BytesN<32> {
        BytesN::from_array(&self.env, &ROOT)
    }

    fn try_create(
        &self,
        share: i128,
        codes: &Vec<BytesN<32>>,
        shares: &Vec<u32>,
        deadline: u64,
    ) -> Result<u32, Error> {
        self.client
            .try_create(
                &self.sender,
                &self.token.address,
                &share,
                codes,
                shares,
                &deadline,
                &self.note(),
            )
            .map(|id| id.unwrap())
            .map_err(|error| error.unwrap())
    }

    /// Three people, one day.
    fn create(&self) -> u32 {
        self.try_create(SHARE, &self.codes(), &self.shares(), NOW + DAY)
            .unwrap()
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

    fn claim(&self, id: u32, claim: &Claim) -> Result<(), Error> {
        let nullifiers = Vec::from_iter(
            &self.env,
            claim
                .nullifiers
                .iter()
                .map(|n| BytesN::from_array(&self.env, n)),
        );
        self.client
            .try_claim(
                &id,
                &self.wallet(claim.wallet),
                &nullifiers,
                &self.proof(&claim.a, &claim.b, &claim.c),
            )
            .map(|ok| ok.unwrap())
            .map_err(|error| error.unwrap())
    }

    fn balance(&self, wallet: &str) -> i128 {
        self.token.balance(&self.wallet(wallet))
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
    assert_eq!(s.token.balance(&s.client.address), 16 * SHARE);
    assert_eq!(s.token.balance(&s.sender), MONEY - 16 * SHARE);
    assert_eq!(s.client.codes(&id), s.codes());
    assert_eq!(s.client.shares(&id), s.shares());
    let payout = s.client.payout(&id);
    assert_eq!(
        (payout.people, payout.shares, payout.claimed),
        (3, ALL_SHARES, 0)
    );
    assert_eq!(payout.note, s.note());
    assert_eq!(s.client.latest(), 1);
    assert_eq!(s.create(), 2);
    assert_eq!(s.client.latest(), 2);
}

#[test]
fn everyone_can_claim_all_their_shares_in_parts() {
    let s = setup();
    let id = s.create();
    for claim in [&FIRST, &THIRD, &SECOND, &FIRST_REST, &THIRD_REST] {
        assert_eq!(s.claim(id, claim), Ok(()));
    }
    // Two of the first person's shares and four of the third's.
    assert_eq!(s.balance(WALLET_1), 6 * SHARE);
    assert_eq!(s.balance(WALLET_2), 10 * SHARE);
    assert_eq!(s.token.balance(&s.client.address), 0);
    assert_eq!(s.client.payout(&id).claimed, ALL_SHARES);
}

#[test]
fn claim_needs_no_authorization() {
    let s = setup();
    let id = s.create();
    s.env.set_auths(&[]);
    assert_eq!(s.claim(id, &FIRST), Ok(()));
}

#[test]
fn a_share_cannot_be_claimed_again_with_a_new_proof_and_wallet() {
    let s = setup();
    let id = s.create();
    assert_eq!(s.claim(id, &FIRST), Ok(()));
    assert_eq!(FIRST.nullifiers, FIRST_AGAIN.nullifiers);
    assert_eq!(s.claim(id, &FIRST), Err(Error::AlreadyClaimed));
    assert_eq!(s.claim(id, &FIRST_AGAIN), Err(Error::AlreadyClaimed));
    assert!(s
        .client
        .is_claimed(&id, &BytesN::from_array(&s.env, &FIRST.nullifiers[0])));
}

#[test]
fn a_claim_that_is_partly_used_pays_nothing() {
    let s = setup();
    let id = s.create();
    assert_eq!(s.claim(id, &FIRST), Ok(()));
    // Its first share is gone, but its second isn't.
    assert_eq!(s.claim(id, &FIRST_OVERLAP), Err(Error::AlreadyClaimed));
    assert_eq!(s.balance(WALLET_2), 0);
    // The failed attempt didn't use up the share that was left.
    assert_eq!(s.claim(id, &FIRST_REST), Ok(()));
    assert_eq!(s.balance(WALLET_2), SHARE);
}

#[test]
fn a_claim_cannot_be_stretched_shrunk_or_reordered() {
    let s = setup();
    let id = s.create();
    let [one, two] = [FIRST.nullifiers[0], FIRST.nullifiers[1]];
    let extra = FIRST_REST.nullifiers[0];
    let try_with = |nullifiers: &'static [[u8; 32]]| {
        s.claim(
            id,
            &Claim {
                nullifiers,
                ..FIRST
            },
        )
    };
    let leak = |list: &[[u8; 32]]| -> &'static [[u8; 32]] {
        std::boxed::Box::leak(list.to_vec().into_boxed_slice())
    };

    assert_eq!(try_with(leak(&[one])), Err(Error::InvalidProof));
    assert_eq!(try_with(leak(&[two, one])), Err(Error::InvalidProof));
    assert_eq!(try_with(leak(&[one, two, extra])), Err(Error::InvalidProof));
    // Zeros are what the circuit uses for places that aren't taken.
    assert_eq!(
        try_with(leak(&[one, two, [0; 32]])),
        Err(Error::InvalidProof)
    );
    assert_eq!(try_with(leak(&[one, one])), Err(Error::AlreadyClaimed));
    assert_eq!(try_with(&[]), Err(Error::BadShares));
    assert_eq!(try_with(leak(&[one; 9])), Err(Error::BadShares));

    assert_eq!(s.claim(id, &FIRST), Ok(()));
}

#[test]
fn altered_proof_or_nullifier_does_not_pay_twice() {
    static ALIASED: [[u8; 32]; 2] = [ALIASED_NULLIFIER, FIRST.nullifiers[1]];
    // Each one is valid by itself, so only the claim record stops it.
    for altered in [
        Claim {
            a: ALTERED_A,
            b: ALTERED_B,
            ..FIRST
        },
        Claim {
            nullifiers: &ALIASED,
            ..FIRST
        },
    ] {
        let fresh = setup();
        let id = fresh.create();
        assert_eq!(fresh.claim(id, &altered), Ok(()));

        let used = setup();
        let id = used.create();
        assert_eq!(used.claim(id, &FIRST), Ok(()));
        assert_eq!(used.claim(id, &altered), Err(Error::AlreadyClaimed));
    }
}

#[test]
fn copied_proof_cannot_be_redirected() {
    let s = setup();
    let id = s.create();
    let stolen = Claim {
        wallet: WALLET_2,
        ..FIRST
    };
    assert_eq!(s.claim(id, &stolen), Err(Error::InvalidProof));
    // The failed attempt didn't use up the real claim.
    assert_eq!(s.claim(id, &FIRST), Ok(()));
}

#[test]
fn proof_does_not_work_for_another_payout_or_nullifier() {
    let s = setup();
    s.create();
    let other = s.create();
    assert_eq!(s.claim(other, &FIRST), Err(Error::InvalidProof));
    let mixed = Claim {
        nullifiers: &THIRD.nullifiers[..2],
        ..FIRST
    };
    assert_eq!(s.claim(1, &mixed), Err(Error::InvalidProof));
}

#[test]
fn proof_does_not_work_for_another_list_or_other_shares() {
    for (people, extra) in [(2, 0), (3, 1)] {
        let s = setup();
        let mut shares = s.shares().slice(0..people);
        let last = shares.pop_back_unchecked();
        shares.push_back(last + extra);
        let id = s
            .try_create(SHARE, &s.codes().slice(0..people), &shares, NOW + DAY)
            .unwrap();
        assert_ne!(s.client.payout(&id).root, s.root());
        assert_eq!(s.claim(id, &FIRST), Err(Error::InvalidProof));
    }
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

/// 1, 2, 3 and so on.
fn numbered_shares(env: &Env, count: u32) -> Vec<u32> {
    Vec::from_iter(env, 1..=count)
}

#[test]
fn the_contract_builds_the_same_tree_as_the_app() {
    let s = setup();
    assert_eq!(s.client.payout(&s.create()).root, s.root());
    for (count, root) in ROOTS {
        s.env.cost_estimate().budget().reset_unlimited();
        let id = s
            .try_create(
                1,
                &numbered_codes(&s.env, count),
                &numbered_shares(&s.env, count),
                NOW + DAY,
            )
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
        s.try_create(1, &codes, &numbered_shares(&s.env, 4), NOW + DAY)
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
    let stuck = Claim {
        wallet: CONTRACT,
        ..FIRST
    };
    assert_eq!(s.claim(id, &stuck), Err(Error::BadRecipient));
    assert_eq!(s.client.payout(&id).claimed, 0);
}

#[test]
fn claims_close_and_refunds_open_at_the_deadline() {
    let s = setup();
    let id = s.create();
    assert_eq!(s.claim(id, &FIRST), Ok(()));

    s.set_time(NOW + DAY - 1);
    assert_eq!(s.client.try_refund(&id), Err(Ok(Error::PayoutStillOpen)));

    s.set_time(NOW + DAY);
    assert_eq!(s.claim(id, &SECOND), Err(Error::PayoutClosed));
    assert_eq!(s.client.refund(&id), 14 * SHARE);
    assert_eq!(s.token.balance(&s.sender), MONEY - 2 * SHARE);
    assert_eq!(s.client.try_refund(&id), Err(Ok(Error::NothingToRefund)));
}

#[test]
fn a_refund_only_takes_its_own_payout() {
    let s = setup();
    let first = s.create();
    s.try_create(SHARE, &s.codes(), &s.shares(), NOW + 10 * DAY)
        .unwrap();
    s.set_time(NOW + DAY);
    s.client.refund(&first);
    assert_eq!(s.token.balance(&s.client.address), 16 * SHARE);
}

#[test]
fn create_rejects_bad_input() {
    let s = setup();
    let (codes, shares, end) = (s.codes(), s.shares(), NOW + DAY);
    let list = |values: &[u32]| Vec::from_slice(&s.env, values);

    for share in [0, -1, i128::MAX, i128::MAX / 15] {
        assert_eq!(
            s.try_create(share, &codes, &shares, end),
            Err(Error::BadAmount)
        );
    }
    for deadline in [NOW, NOW + 91 * DAY] {
        assert_eq!(
            s.try_create(SHARE, &codes, &shares, deadline),
            Err(Error::BadDeadline)
        );
    }
    assert_eq!(
        s.try_create(SHARE, &codes.slice(0..1), &shares.slice(0..1), end),
        Err(Error::BadPeopleCount)
    );
    for bad in [
        list(&[]),
        list(&[1, 1]),
        list(&[1, 1, 1, 1]),
        list(&[1, 0, 1]),
        list(&[1, 1, MAX_SHARES + 1]),
        list(&[1, 1, u32::MAX]),
    ] {
        assert_eq!(s.try_create(1, &codes, &bad, end), Err(Error::BadShares));
    }
    assert!(s
        .try_create(1, &codes, &list(&[1, MAX_SHARES, MAX_SHARES]), end)
        .is_ok());

    let many = numbered_codes(&s.env, MAX_PEOPLE + 1);
    let ones = numbered_shares(&s.env, MAX_PEOPLE + 1);
    assert_eq!(
        s.try_create(1, &many, &ones, end),
        Err(Error::BadPeopleCount)
    );

    let mut twice = codes.clone();
    twice.push_back(codes.last_unchecked());
    assert_eq!(
        s.try_create(SHARE, &twice, &list(&[1, 1, 1, 1]), end),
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
    assert_eq!(s.claim(9, &FIRST), Err(Error::PayoutNotFound));
}

#[test]
#[should_panic(expected = "Unauthorized")]
fn create_needs_the_senders_authorization() {
    let s = setup();
    let attacker = Address::generate(&s.env);
    let args = (
        s.sender.clone(),
        s.token.address.clone(),
        SHARE,
        s.codes(),
        s.shares(),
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
        .create(
            &args.0, &args.1, &args.2, &args.3, &args.4, &args.5, &args.6,
        );
}

#[test]
fn note_length_is_limited() {
    let s = setup();
    let create = |length: usize| {
        s.client.try_create(
            &s.sender,
            &s.token.address,
            &SHARE,
            &s.codes(),
            &s.shares(),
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
        &(3 * SHARE),
        &s.codes(),
        &s.shares(),
        &(NOW + DAY),
        &s.note(),
    );
    assert!(result.is_err());
    assert_eq!(s.client.latest(), 0);
    assert_eq!(s.token.balance(&s.sender), MONEY);
}

/// Plays random moves, good and bad, and checks after each one that the money
/// adds up: the contract holds exactly what open payouts still owe, and nothing
/// is created, lost or paid twice.
fn money_adds_up(seeds: core::ops::RangeInclusive<u64>) {
    let mut claimed = 0;
    for seed in seeds {
        let s = setup();
        let mut random = seed;
        // xorshift, so a failure can be repeated from its seed.
        let mut pick = |limit: u64| {
            random ^= random << 13;
            random ^= random >> 7;
            random ^= random << 17;
            random % limit
        };
        let claims = [
            FIRST,
            FIRST_AGAIN,
            FIRST_OVERLAP,
            FIRST_REST,
            SECOND,
            THIRD,
            THIRD_REST,
        ];
        let mut now = NOW;
        let mut paid = 0;

        for step in 0..25 {
            match pick(8) {
                0 | 1 => {
                    // The proofs only fit the full list.
                    let people = 2 + pick(4).min(1) as u32;
                    let deadline = now + DAY * (1 + pick(3));
                    // Fails without a trace once the sender runs out of money.
                    let _ = s.client.try_create(
                        &s.sender,
                        &s.token.address,
                        &(SHARE / 2),
                        &s.codes().slice(0..people),
                        &s.shares().slice(0..people),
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
                    // Any proof, usually for the payout it was made for.
                    let mut claim = claims[pick(7) as usize];
                    if pick(6) == 0 {
                        claim.wallet = [WALLET_1, WALLET_2][pick(2) as usize];
                    }
                    let id = 1 + pick(6).saturating_sub(4) as u32;
                    if s.claim(id, &claim).is_ok() {
                        paid += s.client.payout(&id).share * claim.nullifiers.len() as i128;
                        claimed += 1;
                    }
                }
            }

            let mut owed = 0;
            for id in 1..=s.client.latest() {
                let payout = s.client.payout(&id);
                assert!(payout.claimed <= payout.shares);
                if !payout.refunded {
                    owed += payout.share * (payout.shares - payout.claimed) as i128;
                }
            }
            let held = s.token.balance(&s.client.address);
            let wallets = s.balance(WALLET_1) + s.balance(WALLET_2);
            assert_eq!(held, owed, "seed {seed}, step {step}");
            assert_eq!(wallets, paid, "seed {seed}, step {step}");
            assert_eq!(
                held + wallets + s.token.balance(&s.sender),
                MONEY,
                "seed {seed}, step {step}"
            );
        }
    }
    // The games are only worth something if plenty of the claims work.
    assert!(claimed > 25, "only {claimed} claims worked");
}

// Split up so they run at the same time.
#[test]
fn money_always_adds_up_1() {
    money_adds_up(1..=15);
}

#[test]
fn money_always_adds_up_2() {
    money_adds_up(16..=30);
}

#[test]
fn money_always_adds_up_3() {
    money_adds_up(31..=45);
}

#[test]
fn money_always_adds_up_4() {
    money_adds_up(46..=60);
}
