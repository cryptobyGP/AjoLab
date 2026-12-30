//! AjoLabs global circles: rotating savings (Ajo / Esusu) in USDC.
//! Payout order is join order. The vault is owned by the circle PDA, so no person holds its keys.
//! UNAUDITED. Devnet and test tokens only.

use anchor_lang::prelude::*;
use anchor_spl::associated_token::get_associated_token_address;
use anchor_spl::token::{self, Mint, Token, TokenAccount, Transfer};

// Placeholder program ID: replace with your own keypair's address before deploying.
declare_id!("AjoC1rc1es111111111111111111111111111111111");

pub const MAX_MEMBERS: usize = 20;
pub const MIN_MEMBERS: u8 = 2;
/// A member is removed on this missed payment.
pub const MISS_LIMIT: u8 = 2;

/// Circle's official USDC mints. The default build is devnet; build with `--features mainnet` for mainnet.
#[cfg(not(feature = "mainnet"))]
pub const USDC_MINT: Pubkey = pubkey!("4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU");
#[cfg(feature = "mainnet")]
pub const USDC_MINT: Pubkey = pubkey!("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v");

const HOUR: i64 = 3_600;
const DAY: i64 = 86_400;

#[program]
pub mod ajo_circles {
    use super::*;

    /// `invited`: the only wallets that may ever join (exactly `seats` of them, no repeats).
    pub fn create_circle(
        ctx: Context<CreateCircle>,
        circle_id: u64,
        rules: Rules,
        invited: Vec<Pubkey>,
    ) -> Result<()> {
        rules.validate()?;
        require!(
            invited.len() == rules.seats as usize
                && (1..invited.len()).all(|i| !invited[..i].contains(&invited[i])),
            AjoError::BadInviteList
        );
        let c = &mut ctx.accounts.circle;
        c.creator = ctx.accounts.creator.key();
        c.circle_id = circle_id;
        c.mint = ctx.accounts.mint.key();
        c.vault = ctx.accounts.vault.key();
        c.bump = ctx.bumps.circle;
        c.rules = rules;
        c.status = Status::Open;
        c.invited = invited.clone();
        emit!(CircleCreated { circle: c.key(), creator: c.creator, mint: c.mint, rules, invited });
        Ok(())
    }

    /// Invited wallets only. Pays the next seat's deposit and takes that seat.
    /// The circle starts once every seat is filled and every deposit is complete.
    /// `max_deposit` (USDC base units): the most the member agrees to pay. If seats moved since
    /// the app showed the amount and it is now higher, nothing is taken.
    pub fn join(ctx: Context<MemberPays>, max_deposit: u64) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        let wallet = ctx.accounts.member.key();
        let deposit;
        {
            let c = &ctx.accounts.circle;
            require!(c.status == Status::Open, AjoError::NotOpen);
            require!(c.invited.contains(&wallet), AjoError::NotInvited);
            require!(c.members.len() < c.rules.seats as usize, AjoError::Full);
            require!(c.seat_of(&wallet).is_none(), AjoError::AlreadyJoined);
            deposit = c.required_deposit(c.members.len())?;
            require!(deposit <= max_deposit, AjoError::DepositAboveMax);
        }
        ctx.accounts.pull(deposit)?;

        let circle_key = ctx.accounts.circle.key();
        let c = &mut ctx.accounts.circle;
        c.members.push(Member { wallet, deposit, ..Member::default() });
        let seat = c.members.len() as u8 - 1;
        emit!(Joined { circle: circle_key, member: wallet, seat, deposit, at: now });
        c.try_start(circle_key, now)
    }

    /// After someone ahead leaves, later members move up to seats with a bigger deposit.
    /// This pays the difference.
    /// `max_amount` (USDC base units): the most the member agrees to pay now. If the seat's
    /// deposit moved again after the app showed the amount, and it is higher, nothing is taken.
    pub fn top_up(ctx: Context<MemberPays>, max_amount: u64) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        let wallet = ctx.accounts.member.key();
        let (seat, amount) = {
            let c = &ctx.accounts.circle;
            require!(c.status == Status::Open, AjoError::NotOpen);
            let seat = c.seat_of(&wallet).ok_or(AjoError::NotMember)?;
            let amount = c.required_deposit(seat)?.saturating_sub(c.members[seat].deposit);
            require!(amount > 0, AjoError::NothingToTopUp);
            require!(amount <= max_amount, AjoError::DepositAboveMax);
            (seat, amount)
        };
        ctx.accounts.pull(amount)?;

        let circle_key = ctx.accounts.circle.key();
        let c = &mut ctx.accounts.circle;
        c.members[seat].deposit = c.required_deposit(seat)?;
        emit!(ToppedUp { circle: circle_key, member: wallet, seat: seat as u8, amount, at: now });
        c.try_start(circle_key, now)
    }

    /// Before the circle starts only. Full deposit back; later members move up one seat.
    pub fn leave(ctx: Context<Leave>) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        let wallet = ctx.accounts.member.key();
        require!(ctx.accounts.circle.status == Status::Open, AjoError::NotOpen);
        let seat = ctx.accounts.circle.seat_of(&wallet).ok_or(AjoError::NotMember)?;
        let amount = ctx.accounts.circle.members[seat].deposit;

        send_from_vault(
            &ctx.accounts.circle,
            &ctx.accounts.vault,
            &ctx.accounts.member_token,
            &ctx.accounts.token_program,
            amount,
        )?;
        let circle_key = ctx.accounts.circle.key();
        ctx.accounts.circle.members.remove(seat);
        emit!(Left { circle: circle_key, member: wallet, refunded: amount, at: now });
        Ok(())
    }

    /// Pay this round's contribution. Accepted until the grace period ends.
    pub fn contribute(ctx: Context<MemberPays>) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        let wallet = ctx.accounts.member.key();
        let amount = ctx.accounts.circle.rules.contribution;
        let seat = {
            let c = &ctx.accounts.circle;
            require!(c.status == Status::Running, AjoError::NotRunning);
            let seat = c.seat_of(&wallet).ok_or(AjoError::NotMember)?;
            require!(c.due & bit(seat) != 0, AjoError::NothingDue);
            require!(c.paid & bit(seat) == 0, AjoError::AlreadyPaid);
            require!(now <= c.grace_end()?, AjoError::TooLate);
            seat
        };
        ctx.accounts.pull(amount)?;

        let circle_key = ctx.accounts.circle.key();
        let c = &mut ctx.accounts.circle;
        c.credit(seat, amount)?;
        emit!(Contributed { circle: circle_key, member: wallet, round: c.round, amount, at: now });
        Ok(())
    }

    /// Settle one late member. The creator chooses until their time limit runs out;
    /// after that (or if the creator is the late one) anyone applies the default.
    pub fn resolve_late(ctx: Context<ResolveLate>, seat: u8, decision: Decision) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        let circle_key = ctx.accounts.circle.key();
        let caller = ctx.accounts.caller.key();
        let c = &mut ctx.accounts.circle;
        let i = seat as usize;

        require!(c.status == Status::Running, AjoError::NotRunning);
        require!(i < c.members.len() && c.due & bit(i) != 0, AjoError::NothingDue);
        require!(c.paid & bit(i) == 0, AjoError::AlreadyPaid);
        // The receiver's own share only goes back to themselves, so it is never penalised.
        require!(seat != c.round, AjoError::ReceiverOwnShare);
        let grace_end = c.grace_end()?;
        require!(now > grace_end, AjoError::NotLateYet);

        let member = c.members[i].wallet;
        let removes = c.members[i].missed.saturating_add(1) >= MISS_LIMIT;
        let deadline = add(grace_end, c.rules.decision_secs)?;
        let creator_removed = c
            .seat_of(&c.creator)
            .is_some_and(|s| c.members[s].removed);
        let creator_may_decide = now <= deadline && member != c.creator && !creator_removed;

        let default = if removes { Decision::Remove } else { Decision::Cover };
        if creator_may_decide {
            require_keys_eq!(caller, c.creator, AjoError::CreatorOnly);
        } else {
            require!(decision == default, AjoError::DefaultOnly);
        }

        let mut covered = 0;
        let mut shortfall = 0;
        match decision {
            Decision::Wait => {
                require!(!c.extended, AjoError::AlreadyExtended);
                // A creator who is late themselves cannot stretch the round for everyone, themselves included.
                let creator_late = c.seat_of(&c.creator).is_some_and(|s| {
                    !c.members[s].removed && c.due & bit(s) != 0 && c.paid & bit(s) == 0
                });
                require!(!creator_late, AjoError::CreatorIsLate);
                c.extended = true;
                c.round_end = add(now, c.rules.wait_secs)?;
            }
            Decision::Cover | Decision::Remove => {
                require!(
                    (decision == Decision::Remove) == removes,
                    AjoError::DecisionNotAllowed
                );
                let amount = c.rules.contribution;
                covered = c.members[i].deposit.min(amount);
                shortfall = amount - covered;
                c.members[i].deposit -= covered;
                c.members[i].missed += 1;
                if covered > 0 {
                    c.credit(i, covered)?;
                }
                if removes {
                    c.members[i].removed = true;
                    c.due &= !bit(i);
                    c.paid &= !bit(i);
                }
            }
        }
        emit!(LateDecision {
            circle: circle_key,
            member,
            round: c.round,
            decision,
            by_creator: creator_may_decide,
            covered,
            shortfall,
            at: now,
        });
        Ok(())
    }

    /// Anyone can trigger. Money can only reach the current seat's own token account.
    /// If the receiver's deposit was used before their turn, that amount is kept back from
    /// the pot and returned to their deposit, so the rounds they still owe stay covered.
    pub fn payout(ctx: Context<Payout>) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        let circle_key = ctx.accounts.circle.key();
        let (receiver, amount, held, round) = {
            let c = &ctx.accounts.circle;
            require!(c.status == Status::Running, AjoError::NotRunning);
            let unpaid = c.due & !c.paid;
            let only_receiver = unpaid == bit(c.round as usize) && now > c.grace_end()?;
            require!(unpaid == 0 || only_receiver, AjoError::StillWaiting);
            let seat = c.round as usize;
            let m = &c.members[seat];
            // Nothing is kept back on the last seat, or from a removed member: they owe no later round.
            let held = if m.removed || c.round + 1 == c.rules.seats {
                0
            } else {
                c.required_deposit(seat)?
                    .saturating_sub(m.deposit)
                    .min(c.collected)
            };
            (m.wallet, c.collected - held, held, c.round)
        };
        require_keys_eq!(
            ctx.accounts.receiver_token.key(),
            get_associated_token_address(&receiver, &ctx.accounts.circle.mint),
            AjoError::WrongTokenAccount
        );
        send_from_vault(
            &ctx.accounts.circle,
            &ctx.accounts.vault,
            &ctx.accounts.receiver_token,
            &ctx.accounts.token_program,
            amount,
        )?;
        emit!(PaidOut { circle: circle_key, receiver, round, amount, at: now });

        let c = &mut ctx.accounts.circle;
        if held > 0 {
            c.members[round as usize].deposit += held;
            emit!(DepositRestored { circle: circle_key, member: receiver, round, amount: held, at: now });
        }
        if !c.members[round as usize].removed {
            c.members[round as usize].received_pot = true;
        }
        c.open_round(circle_key, round + 1, now)?;
        if c.status == Status::Finished {
            emit!(Finished { circle: circle_key, at: now });
        }
        Ok(())
    }

    /// Returns what is left of a deposit once the circle has finished, or straight away for a
    /// member removed before taking a pot (they owe nothing more).
    /// Anyone can trigger; the money only goes to the member.
    pub fn refund_deposit(ctx: Context<Refund>, seat: u8) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        let circle_key = ctx.accounts.circle.key();
        let i = seat as usize;
        let (wallet, amount) = {
            let c = &ctx.accounts.circle;
            require!(i < c.members.len(), AjoError::NotMember);
            let m = &c.members[i];
            require!(
                c.status == Status::Finished || (m.removed && !m.received_pot),
                AjoError::DepositLocked
            );
            require!(m.deposit > 0, AjoError::NothingToRefund);
            (m.wallet, m.deposit)
        };
        require_keys_eq!(
            ctx.accounts.member_token.key(),
            get_associated_token_address(&wallet, &ctx.accounts.circle.mint),
            AjoError::WrongTokenAccount
        );
        send_from_vault(
            &ctx.accounts.circle,
            &ctx.accounts.vault,
            &ctx.accounts.member_token,
            &ctx.accounts.token_program,
            amount,
        )?;
        ctx.accounts.circle.members[i].deposit = 0;
        emit!(Refunded { circle: circle_key, member: wallet, amount, at: now });
        Ok(())
    }
}

// ---------- helpers ----------

fn bit(seat: usize) -> u32 {
    1u32 << seat
}

fn add(a: i64, b: i64) -> Result<i64> {
    a.checked_add(b).ok_or_else(|| error!(AjoError::Overflow))
}

fn send_from_vault<'info>(
    circle: &Account<'info, Circle>,
    vault: &Account<'info, TokenAccount>,
    to: &Account<'info, TokenAccount>,
    token_program: &Program<'info, Token>,
    amount: u64,
) -> Result<()> {
    if amount == 0 {
        return Ok(());
    }
    let id = circle.circle_id.to_le_bytes();
    let seeds: &[&[u8]] = &[b"circle", circle.creator.as_ref(), &id, &[circle.bump]];
    token::transfer(
        CpiContext::new_with_signer(
            token_program.to_account_info(),
            Transfer {
                from: vault.to_account_info(),
                to: to.to_account_info(),
                authority: circle.to_account_info(),
            },
            &[seeds],
        ),
        amount,
    )
}

// ---------- state ----------

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, InitSpace, Debug, PartialEq)]
pub struct Rules {
    /// USDC base units (6 decimals).
    pub contribution: u64,
    pub seats: u8,
    pub round_secs: i64,
    pub grace_secs: i64,
    pub decision_secs: i64,
    /// How long "Wait" extends a round.
    pub wait_secs: i64,
}

impl Rules {
    pub fn validate(&self) -> Result<()> {
        let ok = (1_000_000..=10_000_000_000).contains(&self.contribution)
            && (MIN_MEMBERS..=MAX_MEMBERS as u8).contains(&self.seats)
            && (DAY..=31 * DAY).contains(&self.round_secs)
            && (HOUR..=7 * DAY).contains(&self.grace_secs)
            && (DAY..=14 * DAY).contains(&self.decision_secs)
            && (DAY..=14 * DAY).contains(&self.wait_secs);
        require!(ok, AjoError::BadRules);
        Ok(())
    }
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, InitSpace, Default, Debug)]
pub struct Member {
    pub wallet: Pubkey,
    pub deposit: u64,
    /// Bit r set: this member's money (paid or from deposit) went into round r.
    pub contributed: u32,
    pub missed: u8,
    pub removed: bool,
    /// Has taken a pot as an active member, so still owes the later rounds.
    pub received_pot: bool,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, InitSpace, Default, PartialEq, Eq, Debug)]
pub enum Status {
    #[default]
    Open,
    Running,
    Finished,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug)]
pub enum Decision {
    Wait,
    Cover,
    Remove,
}

#[account]
#[derive(InitSpace)]
pub struct Circle {
    pub creator: Pubkey,
    pub circle_id: u64,
    pub mint: Pubkey,
    pub vault: Pubkey,
    pub bump: u8,
    pub rules: Rules,
    pub status: Status,
    /// Current round, also the seat being paid (0-based).
    pub round: u8,
    pub round_end: i64,
    pub extended: bool,
    /// Seats that owe a contribution this round, and seats that have settled it.
    pub due: u32,
    pub paid: u32,
    /// This round's pot.
    pub collected: u64,
    #[max_len(MAX_MEMBERS)]
    pub members: Vec<Member>,
    #[max_len(MAX_MEMBERS)]
    pub invited: Vec<Pubkey>,
}

impl Circle {
    pub fn seat_of(&self, wallet: &Pubkey) -> Option<usize> {
        self.members.iter().position(|m| m.wallet == *wallet)
    }

    /// max(1, seats - 1 - seat) contributions: what that seat still owes after being paid.
    pub fn required_deposit(&self, seat: usize) -> Result<u64> {
        let shares = (self.rules.seats as usize).saturating_sub(1 + seat).max(1);
        self.rules
            .contribution
            .checked_mul(shares as u64)
            .ok_or_else(|| error!(AjoError::Overflow))
    }

    fn try_start(&mut self, circle: Pubkey, now: i64) -> Result<()> {
        if self.members.len() != self.rules.seats as usize {
            return Ok(());
        }
        for (seat, m) in self.members.iter().enumerate() {
            if m.deposit < self.required_deposit(seat)? {
                return Ok(());
            }
        }
        self.status = Status::Running;
        self.open_round(circle, 0, now)?;
        emit!(Started { circle, at: now });
        Ok(())
    }

    pub fn grace_end(&self) -> Result<i64> {
        add(self.round_end, self.rules.grace_secs)
    }

    fn credit(&mut self, seat: usize, amount: u64) -> Result<()> {
        self.collected = self
            .collected
            .checked_add(amount)
            .ok_or(AjoError::Overflow)?;
        self.paid |= bit(seat);
        self.members[seat].contributed |= bit(self.round as usize);
        Ok(())
    }

    /// Opens the next round that has something to do.
    /// Normal round: every member still in pays.
    /// Removed member's seat: only those who were paid with their money pay it back to them.
    /// A removed member who still owes has their share taken from any deposit left.
    fn open_round(&mut self, circle: Pubkey, from: u8, now: i64) -> Result<()> {
        let still_in = self
            .members
            .iter()
            .enumerate()
            .filter(|(_, m)| !m.removed)
            .fold(0u32, |mask, (i, _)| mask | bit(i));
        self.paid = 0;
        self.collected = 0;
        self.extended = false;

        let amount = self.rules.contribution;
        for r in from..self.rules.seats {
            let receiver = self.members[r as usize];
            let due = if receiver.removed {
                receiver.contributed & still_in
            } else {
                still_in
            };
            // Removed members who owe this round and still have deposit to pay it with.
            let mut draws = 0u32;
            for (i, m) in self.members.iter().enumerate() {
                let owes = if receiver.removed {
                    receiver.contributed & bit(i) != 0
                } else {
                    m.received_pot
                };
                if i != r as usize && m.removed && owes && m.deposit >= amount {
                    draws |= bit(i);
                }
            }
            if due != 0 || draws != 0 {
                for (i, m) in self.members.iter_mut().enumerate() {
                    if draws & bit(i) != 0 {
                        m.deposit -= amount;
                        m.contributed |= bit(r as usize);
                        self.collected = self
                            .collected
                            .checked_add(amount)
                            .ok_or(AjoError::Overflow)?;
                        emit!(DepositUsed { circle, wallet: m.wallet, round: r, amount, at: now });
                    }
                }
                self.round = r;
                self.due = due;
                self.round_end = add(now, self.rules.round_secs)?;
                return Ok(());
            }
        }
        self.round = self.rules.seats;
        self.due = 0;
        self.status = Status::Finished;
        Ok(())
    }
}

// ---------- accounts ----------

#[derive(Accounts)]
#[instruction(circle_id: u64)]
pub struct CreateCircle<'info> {
    #[account(mut)]
    pub creator: Signer<'info>,
    #[account(
        init,
        payer = creator,
        space = 8 + Circle::INIT_SPACE,
        seeds = [b"circle", creator.key().as_ref(), &circle_id.to_le_bytes()],
        bump
    )]
    pub circle: Box<Account<'info, Circle>>,
    #[account(address = USDC_MINT @ AjoError::WrongMint)]
    pub mint: Box<Account<'info, Mint>>,
    #[account(
        init,
        payer = creator,
        seeds = [b"vault", circle.key().as_ref()],
        bump,
        token::mint = mint,
        token::authority = circle
    )]
    pub vault: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct MemberPays<'info> {
    pub member: Signer<'info>,
    #[account(mut, has_one = vault)]
    pub circle: Box<Account<'info, Circle>>,
    #[account(mut)]
    pub vault: Account<'info, TokenAccount>,
    #[account(mut, token::mint = circle.mint, token::authority = member)]
    pub member_token: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
}

impl<'info> MemberPays<'info> {
    fn pull(&self, amount: u64) -> Result<()> {
        token::transfer(
            CpiContext::new(
                self.token_program.to_account_info(),
                Transfer {
                    from: self.member_token.to_account_info(),
                    to: self.vault.to_account_info(),
                    authority: self.member.to_account_info(),
                },
            ),
            amount,
        )
    }
}

#[derive(Accounts)]
pub struct Leave<'info> {
    pub member: Signer<'info>,
    #[account(mut, has_one = vault)]
    pub circle: Box<Account<'info, Circle>>,
    #[account(mut)]
    pub vault: Account<'info, TokenAccount>,
    #[account(mut, token::mint = circle.mint, token::authority = member)]
    pub member_token: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
}

#[derive(Accounts)]
pub struct ResolveLate<'info> {
    pub caller: Signer<'info>,
    #[account(mut)]
    pub circle: Box<Account<'info, Circle>>,
}

#[derive(Accounts)]
pub struct Payout<'info> {
    #[account(mut, has_one = vault)]
    pub circle: Box<Account<'info, Circle>>,
    #[account(mut)]
    pub vault: Account<'info, TokenAccount>,
    #[account(mut)]
    pub receiver_token: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
}

#[derive(Accounts)]
pub struct Refund<'info> {
    #[account(mut, has_one = vault)]
    pub circle: Box<Account<'info, Circle>>,
    #[account(mut)]
    pub vault: Account<'info, TokenAccount>,
    #[account(mut)]
    pub member_token: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
}

// ---------- log ----------

#[event]
pub struct CircleCreated {
    pub circle: Pubkey,
    pub creator: Pubkey,
    pub mint: Pubkey,
    pub rules: Rules,
    pub invited: Vec<Pubkey>,
}
#[event]
pub struct ToppedUp { pub circle: Pubkey, pub member: Pubkey, pub seat: u8, pub amount: u64, pub at: i64 }
#[event]
pub struct Joined { pub circle: Pubkey, pub member: Pubkey, pub seat: u8, pub deposit: u64, pub at: i64 }
#[event]
pub struct Left { pub circle: Pubkey, pub member: Pubkey, pub refunded: u64, pub at: i64 }
#[event]
pub struct Started { pub circle: Pubkey, pub at: i64 }
#[event]
pub struct Contributed { pub circle: Pubkey, pub member: Pubkey, pub round: u8, pub amount: u64, pub at: i64 }
#[event]
pub struct LateDecision {
    pub circle: Pubkey,
    pub member: Pubkey,
    pub round: u8,
    pub decision: Decision,
    pub by_creator: bool,
    pub covered: u64,
    pub shortfall: u64,
    pub at: i64,
}
/// Kept back from a member's own pot to refill the deposit used before their turn.
#[event]
pub struct DepositRestored { pub circle: Pubkey, pub member: Pubkey, pub round: u8, pub amount: u64, pub at: i64 }
/// A removed member's share for a later round, taken from their deposit.
#[event]
pub struct DepositUsed { pub circle: Pubkey, pub wallet: Pubkey, pub round: u8, pub amount: u64, pub at: i64 }
#[event]
pub struct PaidOut { pub circle: Pubkey, pub receiver: Pubkey, pub round: u8, pub amount: u64, pub at: i64 }
#[event]
pub struct Refunded { pub circle: Pubkey, pub member: Pubkey, pub amount: u64, pub at: i64 }
#[event]
pub struct Finished { pub circle: Pubkey, pub at: i64 }

#[error_code]
pub enum AjoError {
    #[msg("Rules are outside the allowed limits")]
    BadRules,
    #[msg("Circle is not open")]
    NotOpen,
    #[msg("Circle is not running")]
    NotRunning,
    #[msg("Circle is full")]
    Full,
    #[msg("This wallet already joined")]
    AlreadyJoined,
    #[msg("Not a member of this circle")]
    NotMember,
    #[msg("Nothing is due from this seat this round")]
    NothingDue,
    #[msg("Already paid this round")]
    AlreadyPaid,
    #[msg("The grace period has ended")]
    TooLate,
    #[msg("This member is not late yet")]
    NotLateYet,
    #[msg("The receiver's own share is not penalised")]
    ReceiverOwnShare,
    #[msg("Only the creator can decide right now")]
    CreatorOnly,
    #[msg("Only the default rule can be applied now")]
    DefaultOnly,
    #[msg("This round was already extended once")]
    AlreadyExtended,
    #[msg("The creator is late too, so they cannot extend the round")]
    CreatorIsLate,
    #[msg("That choice is not allowed for this member's miss count")]
    DecisionNotAllowed,
    #[msg("Some members still have to pay")]
    StillWaiting,
    #[msg("Wrong token account")]
    WrongTokenAccount,
    #[msg("The deposit is still locked")]
    DepositLocked,
    #[msg("Nothing left to refund")]
    NothingToRefund,
    #[msg("Arithmetic overflow")]
    Overflow,
    #[msg("Invite exactly `seats` wallets, with no repeats")]
    BadInviteList,
    #[msg("This wallet is not invited")]
    NotInvited,
    #[msg("Only the official USDC mint is accepted")]
    WrongMint,
    #[msg("This deposit is already complete")]
    NothingToTopUp,
    #[msg("This seat's deposit is now higher than the maximum you set")]
    DepositAboveMax,
}
