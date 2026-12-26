# AjoLabs global circles: design (copied from the design doc)

Friends in different countries save together in USDC in an Ajo circle. The pot sits in a public Solana program nobody can touch; every payment and payout is on record.

## Rules decided
- Payout order follows join order.
- When a member pays late, the creator decides, from a fixed menu and within a time limit.
- Contributions and deposits are in USDC.
- Money inside a circle stays locked until the circle's rules release it.

## Settings (starting values)
- Deposit by seat, paid when joining: seat s (0-based) pays max(1, seats − 1 − s) contributions. A member who moves up a seat tops up before the circle can start.
- Invite-only: the creator lists exactly `seats` wallets at creation; only they can join.
- Joining states a maximum deposit; if the seat now costs more, nothing is taken.
- If a member's deposit was used before their turn, that amount is held back from their pot and returned to the deposit.
- The program accepts Circle's USDC mint only.
- Grace period: 24 hours after a round ends.
- Creator decision limit: 3 days, then the default applies.
- Removal: after 2 missed payments.
- A member can leave before the circle starts and gets the full deposit back. Once running, nobody can leave.

## Actions
Create (anyone; amounts within limits). Join (invited, open, seat free, not joined, seat's deposit). Top up (moved-up member). Start (automatic when full and every deposit is complete).
Pay contribution (member, running, not paid, before round ends). Pay out (anyone; all paid or late rule applied; only to next seat).
Late decision (creator only, past grace, fixed menu, not on own late payment). Apply default (anyone after creator's limit).
Finish and refund (after last payout, unused deposits return).

## Late menu
- Wait: round extends by a set number of days.
- Cover from deposit: late member's deposit makes up the share; receiver paid in full.
- Remove after repeated misses: remaining deposit covers what they owe, rest returned.
Default is cover from deposit. Creator's decisions are logged.

## Nobody can
Take the pot early; change rules after start; skip or reorder seats; send the pot anywhere but the next seat; pay a different amount; decide their own late payment as creator.
