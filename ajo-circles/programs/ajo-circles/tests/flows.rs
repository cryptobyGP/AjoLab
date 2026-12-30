//! Runs the program natively inside solana-program-test (not the deployable SBF build).

use ajo_circles::{accounts, instruction, Circle, Decision, Rules, Status, USDC_MINT};
use anchor_lang::{AccountDeserialize, InstructionData, ToAccountMetas};
use solana_program_test::{processor, ProgramTest, ProgramTestContext};
use solana_sdk::{
    account::Account,
    account_info::AccountInfo,
    clock::Clock,
    entrypoint::ProgramResult,
    instruction::Instruction,
    program_pack::Pack,
    pubkey::Pubkey,
    signature::{Keypair, Signer},
    system_program,
    transaction::Transaction,
};
use spl_associated_token_account::{
    get_associated_token_address, instruction::create_associated_token_account,
};

const USDC: u64 = 1_000_000;
const C: u64 = 10 * USDC;
const START: u64 = 1_000 * USDC;
const DAY: i64 = 86_400;
const FAKE_MINT: Pubkey = Pubkey::new_from_array([7; 32]);

fn entry<'a, 'b, 'c, 'd>(p: &'a Pubkey, a: &'b [AccountInfo<'c>], d: &'d [u8]) -> ProgramResult {
    let a: &[AccountInfo] = Box::leak(Box::new(a.to_vec()));
    // Lifetimes only: the slice above outlives the call.
    let a = unsafe { std::mem::transmute::<&[AccountInfo], &'a [AccountInfo<'a>]>(a) };
    ajo_circles::entry(p, a, d)
}

fn rules(seats: u8) -> Rules {
    Rules {
        contribution: C,
        seats,
        round_secs: 7 * DAY,
        grace_secs: DAY,
        decision_secs: 3 * DAY,
        wait_secs: 2 * DAY,
    }
}

struct T {
    ctx: ProgramTestContext,
    minter: Keypair,
    creator: Keypair,
    circle: Pubkey,
    vault: Pubkey,
    users: Vec<Keypair>,
}

type R = Result<(), String>;

impl T {
    async fn new(n: usize, r: Rules) -> T {
        Self::build(n, r, false).await
    }

    /// `creator_joins`: the creator is also user 0.
    async fn build(n: usize, r: Rules, creator_joins: bool) -> T {
        let mut pt = ProgramTest::new("ajo_circles", ajo_circles::ID, processor!(entry));
        pt.prefer_bpf(false);
        let creator = Keypair::new();
        let mut users: Vec<Keypair> = (0..n).map(|_| Keypair::new()).collect();
        if creator_joins {
            users[0] = creator.insecure_clone();
        }
        let extra = (!creator_joins).then_some(&creator);
        for k in users.iter().chain(extra) {
            pt.add_account(
                k.pubkey(),
                Account { lamports: 1_000_000_000, owner: system_program::ID, ..Account::default() },
            );
        }
        // The program only accepts the USDC address, so plant a test mint there.
        let minter = Keypair::new();
        let mut data = vec![0u8; spl_token::state::Mint::LEN];
        spl_token::state::Mint {
            mint_authority: Some(minter.pubkey()).into(),
            decimals: 6,
            is_initialized: true,
            ..Default::default()
        }
        .pack_into_slice(&mut data);
        for key in [USDC_MINT, FAKE_MINT] {
            pt.add_account(
                key,
                Account { lamports: 1_000_000_000, data: data.clone(), owner: spl_token::ID, ..Account::default() },
            );
        }
        let ctx = pt.start_with_context().await;
        let circle = Pubkey::find_program_address(
            &[b"circle", creator.pubkey().as_ref(), &1u64.to_le_bytes()],
            &ajo_circles::ID,
        )
        .0;
        let vault = Pubkey::find_program_address(&[b"vault", circle.as_ref()], &ajo_circles::ID).0;
        let mut t = T { ctx, minter, creator, circle, vault, users };
        t.fund_users().await;
        let invited = t.keys().into_iter().take(r.seats as usize).collect();
        t.create(r, invited).await.unwrap();
        t
    }

    fn keys(&self) -> Vec<Pubkey> {
        self.users.iter().map(|k| k.pubkey()).collect()
    }

    async fn send(&mut self, ixs: &[Instruction], signers: &[&Keypair]) -> R {
        let hash = self.ctx.get_new_latest_blockhash().await.unwrap();
        let mut all = vec![&self.ctx.payer];
        all.extend_from_slice(signers);
        let tx = Transaction::new_signed_with_payer(ixs, Some(&self.ctx.payer.pubkey()), &all, hash);
        self.ctx.banks_client.process_transaction(tx).await.map_err(|e| e.to_string())
    }

    async fn fund_users(&mut self) {
        let minter = self.minter.insecure_clone();
        let payer = self.ctx.payer.pubkey();
        for k in self.keys() {
            let ixs = [
                create_associated_token_account(&payer, &k, &USDC_MINT, &spl_token::ID),
                spl_token::instruction::mint_to(
                    &spl_token::ID, &USDC_MINT, &get_associated_token_address(&k, &USDC_MINT),
                    &minter.pubkey(), &[], START,
                )
                .unwrap(),
            ];
            self.send(&ixs, &[&minter]).await.unwrap();
        }
    }

    fn ix(&self, a: impl ToAccountMetas, d: impl InstructionData) -> Instruction {
        Instruction { program_id: ajo_circles::ID, accounts: a.to_account_metas(None), data: d.data() }
    }

    fn ata(&self, i: usize) -> Pubkey {
        get_associated_token_address(&self.users[i].pubkey(), &USDC_MINT)
    }

    fn create_ix(&self, id: u64, r: Rules, invited: Vec<Pubkey>, mint: Pubkey) -> Instruction {
        let creator = self.creator.pubkey();
        let circle = Pubkey::find_program_address(
            &[b"circle", creator.as_ref(), &id.to_le_bytes()],
            &ajo_circles::ID,
        )
        .0;
        let vault = Pubkey::find_program_address(&[b"vault", circle.as_ref()], &ajo_circles::ID).0;
        self.ix(
            accounts::CreateCircle {
                creator, circle, mint, vault,
                token_program: spl_token::ID, system_program: system_program::ID,
            },
            instruction::CreateCircle { circle_id: id, rules: r, invited },
        )
    }

    async fn create(&mut self, r: Rules, invited: Vec<Pubkey>) -> R {
        let creator = self.creator.insecure_clone();
        let ix = self.create_ix(1, r, invited, USDC_MINT);
        self.send(&[ix], &[&creator]).await
    }

    async fn top_up(&mut self, i: usize) -> R { self.top_up_max(i, u64::MAX).await }
    async fn top_up_max(&mut self, i: usize, max_amount: u64) -> R { self.member_ix(i, instruction::TopUp { max_amount }).await }

    async fn member_ix(&mut self, i: usize, d: impl InstructionData) -> R {
        let u = self.users[i].insecure_clone();
        let ix = self.ix(
            accounts::MemberPays {
                member: u.pubkey(), circle: self.circle, vault: self.vault,
                member_token: self.ata(i), token_program: spl_token::ID,
            },
            d,
        );
        self.send(&[ix], &[&u]).await
    }
    async fn join(&mut self, i: usize) -> R { self.join_max(i, u64::MAX).await }
    async fn join_max(&mut self, i: usize, max_deposit: u64) -> R {
        self.member_ix(i, instruction::Join { max_deposit }).await
    }
    async fn pay(&mut self, i: usize) -> R { self.member_ix(i, instruction::Contribute {}).await }
    async fn leave(&mut self, i: usize) -> R { self.member_ix(i, instruction::Leave {}).await }

    /// `who`: None = the creator, Some(i) = user i.
    async fn resolve(&mut self, who: Option<usize>, seat: u8, decision: Decision) -> R {
        let k = match who { None => self.creator.insecure_clone(), Some(i) => self.users[i].insecure_clone() };
        let ix = self.ix(
            accounts::ResolveLate { caller: k.pubkey(), circle: self.circle },
            instruction::ResolveLate { seat, decision },
        );
        self.send(&[ix], &[&k]).await
    }

    async fn payout_to(&mut self, i: usize) -> R {
        let ix = self.ix(
            accounts::Payout {
                circle: self.circle, vault: self.vault, receiver_token: self.ata(i),
                token_program: spl_token::ID,
            },
            instruction::Payout {},
        );
        self.send(&[ix], &[]).await
    }

    async fn refund(&mut self, seat: u8, to: usize) -> R {
        let ix = self.ix(
            accounts::Refund {
                circle: self.circle, vault: self.vault, member_token: self.ata(to),
                token_program: spl_token::ID,
            },
            instruction::RefundDeposit { seat },
        );
        self.send(&[ix], &[]).await
    }

    async fn state(&mut self) -> Circle {
        let a = self.ctx.banks_client.get_account(self.circle).await.unwrap().unwrap();
        Circle::try_deserialize(&mut a.data.as_slice()).unwrap()
    }

    async fn token(&mut self, key: Pubkey) -> u64 {
        let a = self.ctx.banks_client.get_account(key).await.unwrap().unwrap();
        spl_token::state::Account::unpack(&a.data).unwrap().amount
    }
    async fn bal(&mut self, i: usize) -> u64 { let k = self.ata(i); self.token(k).await }
    async fn vault_bal(&mut self) -> u64 { let k = self.vault; self.token(k).await }

    async fn warp(&mut self, secs: i64) {
        let mut c: Clock = self.ctx.banks_client.get_sysvar().await.unwrap();
        c.unix_timestamp += secs;
        self.ctx.set_sysvar(&c);
    }
    /// Jump to one hour after the current round's grace period.
    async fn go_late(&mut self) {
        let s = self.state().await;
        let c: Clock = self.ctx.banks_client.get_sysvar().await.unwrap();
        self.warp(s.grace_end().unwrap() - c.unix_timestamp + 3600).await;
    }

    async fn join_all(&mut self) {
        for i in 0..self.users.len() { self.join(i).await.unwrap(); }
    }
    /// The listed users pay, then the pot goes to `receiver`.
    async fn round(&mut self, payers: &[usize], receiver: usize) {
        for &i in payers { self.pay(i).await.unwrap(); }
        self.payout_to(receiver).await.unwrap();
    }
}

fn fails(r: R, code: ajo_circles::AjoError) {
    let n = 6000 + code as u32;
    let e = r.expect_err("expected a refusal");
    assert!(e.contains(&format!("{n:#x}")), "expected error {n:#x}, got {e}");
}

use ajo_circles::AjoError as E;

#[tokio::test]
async fn happy_path_everyone_ends_where_they_started() {
    let mut t = T::new(3, rules(3)).await;
    t.join_all().await;
    assert_eq!(t.state().await.status, Status::Running);
    assert_eq!(t.vault_bal().await, 4 * C); // deposits of 2, 1 and 1
    for r in 0..3 {
        fails(t.refund(0, 0).await, E::DepositLocked);
        t.pay(0).await.unwrap();
        fails(t.pay(0).await, E::AlreadyPaid);
        t.pay(1).await.unwrap();
        fails(t.payout_to(r).await, E::StillWaiting);
        t.pay(2).await.unwrap();
        fails(t.payout_to((r + 1) % 3).await, E::WrongTokenAccount);
        t.payout_to(r).await.unwrap();
    }
    assert_eq!(t.state().await.status, Status::Finished);
    for i in 0..3 {
        t.refund(i as u8, i).await.unwrap();
        fails(t.refund(i as u8, i).await, E::NothingToRefund);
        assert_eq!(t.bal(i).await, START);
    }
    assert_eq!(t.vault_bal().await, 0);
}

#[tokio::test]
async fn late_member_creator_menu_and_limits() {
    let mut t = T::new(3, rules(3)).await;
    t.join_all().await;
    t.pay(0).await.unwrap();
    t.pay(1).await.unwrap();
    fails(t.resolve(None, 2, Decision::Cover).await, E::NotLateYet);
    t.warp(7 * DAY + 3600).await; // inside grace
    fails(t.resolve(None, 2, Decision::Cover).await, E::NotLateYet);
    t.go_late().await;
    fails(t.pay(2).await, E::TooLate);
    fails(t.resolve(Some(1), 2, Decision::Cover).await, E::CreatorOnly);
    fails(t.resolve(None, 2, Decision::Remove).await, E::DecisionNotAllowed);
    t.resolve(None, 2, Decision::Wait).await.unwrap();
    t.go_late().await;
    fails(t.resolve(None, 2, Decision::Wait).await, E::AlreadyExtended);
    t.resolve(None, 2, Decision::Cover).await.unwrap();
    t.payout_to(0).await.unwrap();
    assert_eq!(t.bal(0).await, START - 3 * C + 3 * C);
    assert_eq!(t.state().await.members[2].deposit, 0);
}

#[tokio::test]
async fn late_member_can_pay_after_wait() {
    let mut t = T::new(2, rules(2)).await;
    t.join_all().await;
    t.pay(0).await.unwrap();
    t.go_late().await;
    t.resolve(None, 1, Decision::Wait).await.unwrap();
    t.pay(1).await.unwrap();
    t.payout_to(0).await.unwrap();
}

#[tokio::test]
async fn default_applies_after_the_creator_time_limit() {
    let mut t = T::new(3, rules(3)).await;
    t.join_all().await;
    t.pay(0).await.unwrap();
    t.pay(1).await.unwrap();
    t.go_late().await;
    t.warp(3 * DAY).await;
    fails(t.resolve(None, 2, Decision::Wait).await, E::DefaultOnly);
    t.resolve(Some(0), 2, Decision::Cover).await.unwrap();
    t.payout_to(0).await.unwrap();
}

#[tokio::test]
async fn receiver_own_share_is_never_penalised() {
    let mut t = T::new(3, rules(3)).await;
    t.join_all().await;
    t.pay(1).await.unwrap();
    t.pay(2).await.unwrap();
    fails(t.payout_to(0).await, E::StillWaiting);
    t.go_late().await;
    fails(t.resolve(None, 0, Decision::Cover).await, E::ReceiverOwnShare);
    t.payout_to(0).await.unwrap();
    assert_eq!(t.bal(0).await, START - 2 * C + 2 * C);
    assert_eq!(t.state().await.members[0].missed, 0);
}

/// Never received, removed: earlier receivers pay their money back at their seat.
#[tokio::test]
async fn removed_before_their_turn_gets_contributions_back() {
    let mut t = T::new(4, rules(4)).await;
    t.join_all().await;
    // Seat 3 pays round 0, then misses rounds 1 and 2.
    t.round(&[0, 1, 2, 3], 0).await;
    for i in 0..3 { t.pay(i).await.unwrap(); }
    t.go_late().await;
    t.resolve(None, 3, Decision::Cover).await.unwrap();
    t.payout_to(1).await.unwrap();
    for i in 0..3 { t.pay(i).await.unwrap(); }
    t.go_late().await;
    fails(t.resolve(None, 3, Decision::Cover).await, E::DecisionNotAllowed);
    t.resolve(None, 3, Decision::Remove).await.unwrap();
    t.payout_to(2).await.unwrap(); // one share short: deposit was used up
    // Seat 3's turn: only seats 0 and 1 (who got its money) owe.
    let s = t.state().await;
    assert_eq!((s.round, s.due), (3, 0b0011));
    fails(t.pay(2).await, E::NothingDue);
    t.round(&[0, 1], 3).await;
    assert_eq!(t.state().await.status, Status::Finished);
    assert_eq!(t.bal(3).await, START, "got back both shares it put in");
    fails(t.refund(3, 3).await, E::NothingToRefund);
    for i in 0..3 { t.refund(i as u8, i).await.unwrap(); }
    assert_eq!(t.vault_bal().await, 0);
    assert_eq!(t.bal(0).await, START);
    assert_eq!(t.bal(1).await, START);
    // Seat 2's short pot is offset: it never owes seat 3 anything back.
    assert_eq!(t.bal(2).await, START);
}

#[tokio::test]
async fn removed_seat_collects_only_from_members_it_paid() {
    let mut t = T::new(3, rules(3)).await;
    t.join_all().await;
    // Seat 2 never pays: deposit covers round 0 (so only seat 0 got its money), removed in round 1.
    for r in 0..2 {
        t.pay(0).await.unwrap();
        t.pay(1).await.unwrap();
        t.go_late().await;
        let d = if r == 0 { Decision::Cover } else { Decision::Remove };
        t.resolve(None, 2, d).await.unwrap();
        t.payout_to(r).await.unwrap();
    }
    let s = t.state().await;
    assert_eq!((s.status, s.round, s.due), (Status::Running, 2, 0b001));
}

#[tokio::test]
async fn creator_cannot_judge_their_own_late_payment() {
    let mut t = T::build(3, rules(3), true).await;
    t.join_all().await;
    t.round(&[0, 1, 2], 0).await;
    t.pay(1).await.unwrap();
    t.pay(2).await.unwrap();
    t.go_late().await;
    fails(t.resolve(None, 0, Decision::Wait).await, E::DefaultOnly);
    t.resolve(None, 0, Decision::Cover).await.unwrap();
}

// ---------- invite list ----------

#[tokio::test]
async fn only_invited_wallets_can_join() {
    let mut t = T::new(4, rules(3)).await; // users 0..3 are invited, user 3 is not
    fails(t.join(3).await, E::NotInvited);
    t.join(0).await.unwrap();
    fails(t.join(3).await, E::NotInvited);
    assert_eq!(t.bal(3).await, START);
    assert_eq!(t.state().await.invited, t.keys()[..3].to_vec());
}

#[tokio::test]
async fn bad_invite_lists_are_refused() {
    let mut t = T::new(4, rules(3)).await;
    let creator = t.creator.insecure_clone();
    let k = t.keys();
    for (id, list) in [(2, vec![]), (3, k.clone()), (4, vec![k[0], k[1], k[0]])] {
        let ix = t.create_ix(id, rules(3), list, USDC_MINT);
        fails(t.send(&[ix], &[&creator]).await, E::BadInviteList);
    }
    for (id, list) in [(5, vec![k[0]]), (6, vec![k[0], k[1]])] {
        let ix = t.create_ix(id, rules(3), list, USDC_MINT); // fewer than seats
        fails(t.send(&[ix], &[&creator]).await, E::BadInviteList);
    }
    let ix = t.create_ix(7, rules(3), vec![k[0], k[1], k[3]], USDC_MINT);
    t.send(&[ix], &[&creator]).await.unwrap();
}

#[tokio::test]
async fn a_full_invite_list_of_20_fits_in_one_transaction() {
    let mut t = T::new(3, rules(3)).await;
    let creator = t.creator.insecure_clone();
    let list: Vec<Pubkey> = (0..20).map(|_| Pubkey::new_unique()).collect();
    let ix = t.create_ix(2, rules(20), list, USDC_MINT);
    // Signature count byte + one signature + message, against the 1232-byte packet limit.
    let msg = solana_sdk::message::Message::new(&[ix.clone()], Some(&creator.pubkey()));
    let size = 1 + 64 + msg.serialize().len();
    assert!(size <= 1232, "{size}");
    t.send(&[ix], &[&creator]).await.unwrap();
}

// ---------- pinned mint ----------

#[tokio::test]
async fn any_other_mint_is_refused() {
    let mut t = T::new(3, rules(3)).await;
    let creator = t.creator.insecure_clone();
    let ix = t.create_ix(2, rules(3), t.keys(), FAKE_MINT);
    fails(t.send(&[ix], &[&creator]).await, E::WrongMint);
}

#[tokio::test]
async fn bad_rules_are_refused() {
    for r in [rules(1), rules(21), Rules { contribution: 1, ..rules(3) }] {
        assert!(r.validate().is_err());
    }
    assert!(rules(20).validate().is_ok());
}

// ---------- seat deposits and top-up ----------

#[tokio::test]
async fn each_seat_pays_its_own_deposit() {
    let mut t = T::new(5, rules(5)).await;
    for (i, shares) in [4u64, 3, 2, 1, 1].into_iter().enumerate() {
        t.join(i).await.unwrap();
        assert_eq!(t.bal(i).await, START - shares * C, "seat {i}");
        assert_eq!(t.state().await.members[i].deposit, shares * C);
    }
    assert_eq!(t.state().await.status, Status::Running);
}

#[tokio::test]
async fn join_never_takes_more_than_the_maximum() {
    let mut t = T::new(5, rules(5)).await;
    t.join(0).await.unwrap();
    // User 1's app shows seat 1: 3 shares. User 0 leaves first, so seat 0 (4 shares) is next.
    t.leave(0).await.unwrap();
    fails(t.join_max(1, 3 * C).await, E::DepositAboveMax);
    assert_eq!(t.bal(1).await, START);
    assert_eq!(t.vault_bal().await, 0);
    assert!(t.state().await.members.is_empty());
    fails(t.join_max(1, 4 * C - 1).await, E::DepositAboveMax);
    t.join_max(1, 4 * C).await.unwrap(); // exactly the maximum is fine
    t.join_max(2, 10 * C).await.unwrap(); // a higher maximum still pays only the seat's amount
    assert_eq!(t.bal(1).await, START - 4 * C);
    assert_eq!(t.bal(2).await, START - 3 * C);
}

#[tokio::test]
async fn moved_up_members_must_top_up_before_the_start() {
    let mut t = T::new(5, rules(5)).await;
    for i in 0..4 { t.join(i).await.unwrap(); }
    fails(t.top_up(1).await, E::NothingToTopUp);
    fails(t.top_up(4).await, E::NotMember);
    t.leave(0).await.unwrap();
    assert_eq!(t.bal(0).await, START);
    t.join(0).await.unwrap(); // back in, at seat 3
    t.join(4).await.unwrap(); // full, but users 1, 2, 3 are one share short
    assert_eq!(t.state().await.status, Status::Open);
    fails(t.pay(1).await, E::NotRunning);
    // a top-up that costs more than the member agreed to is refused, and nothing is taken
    fails(t.top_up_max(1, 0).await, E::DepositAboveMax);
    for i in [1, 2, 3] {
        assert_eq!(t.state().await.status, Status::Open);
        t.top_up(i).await.unwrap();
    }
    let s = t.state().await;
    assert_eq!(s.status, Status::Running);
    let deposits: Vec<u64> = s.members.iter().map(|m| m.deposit / C).collect();
    assert_eq!(deposits, [4, 3, 2, 1, 1]);
    assert_eq!(t.vault_bal().await, 11 * C);
    fails(t.top_up(1).await, E::NotOpen);
}

#[tokio::test]
async fn a_member_who_will_not_top_up_cannot_trap_anyone() {
    let mut t = T::new(3, rules(3)).await;
    t.join(0).await.unwrap();
    t.join(1).await.unwrap();
    t.leave(0).await.unwrap();
    t.join(2).await.unwrap();
    t.join(0).await.unwrap();
    assert_eq!(t.state().await.status, Status::Open);
    for i in [0, 2, 1] { t.leave(i).await.unwrap(); }
    for i in 0..3 { assert_eq!(t.bal(i).await, START); }
    assert_eq!(t.vault_bal().await, 0);
}

/// Each seat in turn takes the pot and never pays again. Nobody else loses anything.
#[tokio::test]
async fn take_the_pot_and_leave_costs_the_others_nothing() {
    for thief in 0..5usize {
        for pays_own_round in [true, false] {
            let mut t = T::new(5, rules(5)).await;
            t.join_all().await;
            let honest: Vec<usize> = (0..5).filter(|&i| i != thief).collect();
            let mut misses = 0;
            for r in 0..5 {
                for &i in &honest { t.pay(i).await.unwrap(); }
                if r < thief || (r == thief && pays_own_round) {
                    t.pay(thief).await.unwrap();
                } else if r == thief {
                    t.go_late().await;
                } else if misses < 2 {
                    t.go_late().await;
                    let d = if misses == 0 { Decision::Cover } else { Decision::Remove };
                    t.resolve(None, thief as u8, d).await.unwrap();
                    misses += 1;
                    fails(t.refund(thief as u8, thief).await, E::DepositLocked);
                }
                t.payout_to(r).await.unwrap();
            }
            assert_eq!(t.state().await.status, Status::Finished);
            for i in 0..5 {
                if t.state().await.members[i].deposit > 0 {
                    t.refund(i as u8, i).await.unwrap();
                }
            }
            for &i in &honest {
                assert_eq!(t.bal(i).await, START, "thief {thief}, member {i}");
            }
            assert_eq!(t.bal(thief).await, START, "thief {thief} came out ahead or behind");
            assert_eq!(t.vault_bal().await, 0);
        }
    }
}

// ---------- deposit used before a member's turn ----------

#[tokio::test]
async fn seat_3_covered_in_round_1_then_leaves_after_being_paid() {
    let mut t = T::new(5, rules(5)).await;
    t.join_all().await;
    let others = [0, 1, 2, 4];
    t.round(&[0, 1, 2, 3, 4], 0).await;

    // Round 1: seat 3 misses and its one-share deposit covers it.
    for i in others { t.pay(i).await.unwrap(); }
    t.go_late().await;
    t.resolve(None, 3, Decision::Cover).await.unwrap();
    assert_eq!(t.state().await.members[3].deposit, 0);
    t.payout_to(1).await.unwrap();

    t.round(&[0, 1, 2, 3, 4], 2).await;

    // Round 3: seat 3 is paid, less the one share that goes back into its deposit.
    for i in [0, 1, 2, 3, 4] { t.pay(i).await.unwrap(); }
    let before = t.bal(3).await;
    t.payout_to(3).await.unwrap();
    assert_eq!(t.bal(3).await, before + 4 * C);
    assert_eq!(t.state().await.members[3].deposit, C);

    // Round 4: seat 3 stops paying. Second miss, so it is removed.
    for i in others { t.pay(i).await.unwrap(); }
    t.go_late().await;
    t.resolve(None, 3, Decision::Remove).await.unwrap();
    t.payout_to(4).await.unwrap();

    assert_eq!(t.state().await.status, Status::Finished);
    for i in others {
        t.refund(i as u8, i).await.unwrap();
        assert_eq!(t.bal(i).await, START, "member {i}");
    }
    assert_eq!(t.bal(3).await, START);
    assert_eq!(t.vault_bal().await, 0);
}

/// Every seat, covered in every possible earlier round, then stops once paid.
#[tokio::test]
async fn covered_before_their_turn_then_leaving_costs_the_others_nothing() {
    for thief in 1..5usize {
        for missed_round in 0..thief {
            let mut t = T::new(5, rules(5)).await;
            t.join_all().await;
            let honest: Vec<usize> = (0..5).filter(|&i| i != thief).collect();
            for r in 0..5 {
                for &i in &honest { t.pay(i).await.unwrap(); }
                if r == missed_round || r > thief {
                    // Once removed, nothing is due from them.
                    if t.state().await.due & (1 << thief) != 0 {
                        let d = if t.state().await.members[thief].missed == 0 {
                            Decision::Cover
                        } else {
                            Decision::Remove
                        };
                        t.go_late().await;
                        t.resolve(None, thief as u8, d).await.unwrap();
                    }
                } else {
                    t.pay(thief).await.unwrap();
                }
                t.payout_to(r).await.unwrap();
            }
            assert_eq!(t.state().await.status, Status::Finished);
            for i in 0..5 {
                if t.state().await.members[i].deposit > 0 {
                    t.refund(i as u8, i).await.unwrap();
                }
            }
            for i in 0..5 {
                assert_eq!(t.bal(i).await, START, "thief {thief}, missed {missed_round}, member {i}");
            }
            assert_eq!(t.vault_bal().await, 0);
        }
    }
}

#[tokio::test]
async fn removed_before_their_turn_gets_unused_deposit_back_at_once() {
    let mut t = T::new(6, rules(6)).await;
    t.join_all().await;
    for r in 0..2 {
        for i in [0, 1, 3, 4, 5] { t.pay(i).await.unwrap(); }
        t.go_late().await;
        let d = if r == 0 { Decision::Cover } else { Decision::Remove };
        t.resolve(None, 2, d).await.unwrap();
        t.payout_to(r).await.unwrap();
    }
    t.refund(2, 2).await.unwrap(); // the third share, never used
    t.round(&[0, 1], 2).await; // the two it paid give the money back
    for r in 3..6 { t.round(&[0, 1, 3, 4, 5], r).await; }
    for i in [0, 1, 3, 4, 5] { t.refund(i as u8, i).await.unwrap(); }
    for i in 0..6 { assert_eq!(t.bal(i).await, START, "member {i}"); }
    assert_eq!(t.vault_bal().await, 0);
}

#[tokio::test]
async fn late_creator_cannot_extend_the_round() {
    let mut t = T::new(3, rules(3)).await;
    t.join_all().await;
    t.pay(1).await.unwrap(); // the creator (seat 0) and seat 2 both miss the round
    t.go_late().await;
    fails(t.resolve(None, 2, Decision::Wait).await, E::CreatorIsLate);
}
