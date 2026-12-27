# Security check, December 2026

A full pass over the platform as an attacker: every API route as a guest, a
buyer, a seller, a packer and a stranger; forged sessions; cross-site requests;
requests sent at the same moment; and malformed input. Everything found is
fixed, and each fix has a check in `npm test` that failed before it.

No route let one person read or change what belongs to another.

## Found and fixed

| What went wrong | Now | Check |
| --- | --- | --- |
| Choosing a refund and store credit at the same moment gave the buyer both | The order records one choice before anything is paid out | `smoke-races` |
| Cancelling an order paid with store credit, when the save lost to another change, returned the credit and then owed it again in cash | The order is saved first, the credit returned after | `smoke-races` |
| Two extra payments moved onto one order at once: both taken, one arrived | The second is added to what the first left, or goes back whole | `smoke-races` |
| Several copies of one review, page rating or unboxing post | One per order or page and writer | `smoke-races` |
| Reports filed at the same moment overwrote each other | Each is added to the list as it is now (`changeReports`) | `smoke-races` |
| Payment references, reasons and messages had no limit, so an order could outgrow what the database stores | Cut to 120, 500 and 2,000 characters | `smoke-bad-input` |
| A listing saved with a condition or tags that were not text broke its own page and others' | Refused | `smoke-bad-input` |
| Shared-link pages from the API had none of the site's security headers | The same set as the files (`api/src/page-headers.ts`) | `check-swa-config` |
| About 70 routes answered malformed input with a 500 | One check of every body (`api/src/body-check.ts`) | `smoke-bad-input` |
| Password reset said which addresses have an account, and never stopped counting out authenticator codes | One answer for every wrong code; ten tries an hour an account | `smoke-bad-input` |
| A buyer's name that is a formula could run in a downloaded spreadsheet | Defused (`app/src/csv.ts`) | `smoke-bad-input` |

### Second pass, 27 December

The same check again. Everything above held; these are what overlapping
requests could still do.

| What went wrong | Now | Check |
| --- | --- | --- |
| A dispute on an order, or on somebody's words, opened twice at once was two disputes and two fees | One: its id is worked out from the order and how many it has had, and the fee is taken after | `smoke-races-community` |
| A paid appeal, or an artist paid with protection, sent twice at once took the fee twice | Saved first, charged after | `smoke-races-community` |
| A reply to a dispute could undo a settlement, or another reply | Every write checks the version; a reply is added again to what is there now | `smoke-races-community` |
| Somebody joining a forum could undo a ban made at the same moment | `mutateForum` decides on the forum as it is when written | `smoke-races-community`, `smoke-cosmos-writes` |
| Reactions to messages and comments, and answers and +Me on wants, were lost or miscounted | `mutateMessage`, `mutateComment`, `mutateWant` | `smoke-races-community`, `smoke-cosmos-writes` |

### Third pass, 27 December

| What went wrong | Now | Check |
| --- | --- | --- |
| Limits per address (sign-up, sign-in, reset, photo scans) believed a header the caller types, `x-azure-clientip`; without it, everybody behind one Azure front end shared an address | `clientIp` reads the second hop from the end of `x-forwarded-for`, which only Static Web Apps writes | `smoke-security` |
| New accounts with nothing confirmed could rate any page, store or product | A confirmed email first, and 10 ratings a minute, 60 a day (`api/src/rating-guard.ts`) | `smoke-ratings`, `smoke-dna` |
| Changing one rating over and over told the shop every time | A new rating always, a changed one once a day | `smoke-ratings` |
| A timed sale stopped while the clock was running it kept running | Stopped first, tidied after; the clock adds what it did to the sale as it is now | `smoke-races-sales` |
| Platform fees paid twice at once were paid twice | The payment is refused if another was written since the bill was read | `smoke-races-sales` |
| Two people pressing "Remind me" together: one was forgotten | `mutatePowerSale` | `smoke-races-sales`, `smoke-cosmos-writes` |
| A buyer leaving a waitlist as the shop accepted them was put back, and could be counted as a no-show | A decision is written only on the place as it was read (`changeEntry`) | `smoke-races-sales`, `smoke-cosmos-writes` |
| Discarding a photo with a malformed address answered 500 | No such photo | `smoke-api` |

## For whoever changes this next

- **A fee:** `quoteFee`, save what it is for, then `recordFee`. Never the fee before the save that can lose.
- **A document many people write** (a forum, a message, a want): `mutate...`, never read, change and save.
- **Money between two documents:** save the one that decides first, then the
  other with `changeOrder` / `changeUser` (`api/src/change.ts`), which read
  again when they lose a race.
- **One of something per person:** give it a `stableId`, not a random one.
- **Overlapping requests** never show on the local store as it is. Use
  `scripts/race-store.mjs`, which makes it behave like Cosmos.
- **The visitor's address** is `clientIp` and nothing else. No header but
  `x-forwarded-for` is the platform's, and only its last two hops are.
- **A new field that is always text** goes in the list in `body-check.ts`.
