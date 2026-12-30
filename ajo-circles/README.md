# AjoLabs global circles: contract

USDC rotating savings circle (Anchor 0.31.1), built from `DESIGN.md`.

**Not deployable yet. Unaudited. No real money.**

## Status
- **Latest changes (26 and 30 Dec 2026): `top_up` takes `max_amount`, and `Wait` is blocked when the creator is late (`CreatorIsLate`). Both were edited without a compiler, so run `cargo test` before anything else.**
- `cargo test`: 21 contract tests pass, on both the devnet and `mainnet` builds. They run the program as native Rust in `solana-program-test`.
- **`anchor build` has not been run.** The program has never been compiled to SBF or deployed, so compute
  and stack limits are unverified. Downloading the Solana tools was blocked in the session that wrote this.
- To build on your own machine, with the Solana (Agave) tools and Anchor 0.31.1 installed:
  1. `anchor build` once, then `anchor keys sync` to replace the placeholder program ID, then `anchor build` again.
  2. Read the build output for any "stack offset" errors.
  3. Deploy to devnet and run one full circle before trusting it.
- USDC: the default build accepts devnet USDC only. Mainnet: `anchor build -- --features mainnet`.

## Instructions
`create_circle`, `join`, `top_up`, `leave`, `contribute`, `resolve_late`, `payout`, `refund_deposit`.
Nothing runs on its own: the app (or anyone) calls `payout`, the default late rule and refunds.

## Choices made where the design was silent
- Payment is accepted until the 24h grace period ends.
- Wait: 2 days is used in tests (set per circle, 1 to 14), counted from the decision, once per round.
- The second missed payment can only Wait or Remove, and the default is Remove.
- The receiver's own late share is not penalised; they just get that much less.
- Removed before their turn: at their seat, members who were paid with their money pay it back.
- Removed after their turn: leftover deposit pays their later shares.
- Deposit used before your turn: the used amount is kept back from your pot and returned to your deposit.
  Not on the last seat, which owes nothing afterwards.
- The invite list must have exactly as many wallets as seats.
- `join` takes `max_deposit` and `top_up` takes `max_amount`. Each refuses, and takes nothing, if the cost is now higher.
- The next round starts when the last one is paid out.
- Limits: 2-20 seats, 1-10,000 USDC, rounds 1-31 days.

## Known problems (decide before real money)
1. **An invited wallet that never joins stops the start,** and the list cannot be edited. Members can
   leave and get their deposits back.
2. **One member who will not top up stops the start.** Others can leave and get their deposits back.
3. **Your seat can differ from the one the app showed** if others join or leave first. `max_deposit` and
   `max_amount` stop a bigger charge, but you can still get another seat within them.
4. **A frozen receiver account stops the circle**, locking the pot and deposits until it is unfrozen.
5. Early seats lock a lot: in a 20-seat circle, seat 1 deposits 19 contributions.
6. No instruction closes a finished circle, so its rent stays locked.
