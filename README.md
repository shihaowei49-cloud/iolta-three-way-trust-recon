# IOLTA/IOLA Three-Way Trust Reconciliation

Zero-dependency ESM for reconciling a trust bank statement, the checkbook, and individual client matter balances in exact cents. [Interactive GitHub Pages demo](https://shihaowei49-cloud.github.io/iolta-three-way-trust-recon/)

## Usage

Copy `src/index.js` into an ESM project or install a local checkout with `npm install /path/to/iolta-three-way-trust-recon` and import the package by name.

```js
import { reconcileTrustAccount } from './src/index.js';

const close = reconcileTrustAccount({
  statementDate: '2026-11-30',
  statementBalanceCents: 1_000_000,
  checkbookBalanceCents: 1_050_000,
  depositsInTransit: [{ id: 'D-1', date: '2026-11-30', amountCents: 125_000 }],
  outstandingChecks: [{ id: 'C-1', date: '2026-06-03', amountCents: 75_000 }],
  matterLedgers: [
    { id: 'M-101', balanceCents: 1_055_000 },
    { id: 'M-102', balanceCents: -5_000 },
  ],
});

console.log(close.proof.tiesOut); // true
console.log(close.needsReview); // true
console.log(close.negativeMatters); // [{ id: 'M-102', balanceCents: -5000n }]
console.log(close.staleChecks[0].ageDays); // 180
```

## Inputs and proof

| Field | Meaning |
| --- | --- |
| `statementDate` | Closing date in `YYYY-MM-DD` format. |
| `statementBalanceCents` | Closing balance as reported on the bank statement. |
| `checkbookBalanceCents` | Independently recorded closing balance in the trust checkbook. |
| `depositsInTransit` | Positive deposits booked by the cutoff and missing from the statement. Each row has `id`, `date`, and `amountCents`. |
| `outstandingChecks` | Positive checks booked by the cutoff and still uncleared. Same row shape as deposits. |
| `matterLedgers` | Individual signed closing balances. Each row has `id` and `balanceCents`. |
| `staleCheckDays` | Positive integer threshold for review. Defaults to 180 calendar days, inclusive. |

The three row collections default to empty arrays. Use complete source records for a real close. IDs must be unique within each collection and trimmed. Dates must be valid calendar dates, and an adjustment dated after the cutoff is rejected. Every amount uses a safe integer or `BigInt` in cents. Currency results are `BigInt`, and JSON exports should serialize them as decimal strings.

`totals` shows the statement plus in-transit deposits minus outstanding checks, alongside the supplied checkbook balance and the sum of signed matter balances. `proof` reports all three pairwise differences with the order indicated by the field names. `proof.tiesOut` is true when every difference equals zero.

`needsReview` is true for a mismatch, a negative matter, a stale check, or a negative control balance. Negative matter balances flag a possible overdraft or cross-matter use of funds for investigation. The age threshold uses calendar days at UTC midnight, and a stale check remains outstanding until the source records are updated. A tie-out establishes agreement among the supplied balances. Review transaction history and source records to establish what happened to the funds.

## Run locally

Use Node.js 20 or later. Run `node --test` from the package root. For the demo, serve the `docs/` directory over HTTP or select it as the GitHub Pages source. When editing the engine, run `cp src/index.js docs/lib.js` to refresh the standalone demo module.

[Trust reconciliation](https://trustrecon.shihaoeth.site/?utm_source=github_oss&utm_medium=repo_pages&utm_campaign=quality_wave_4) · [Statement packs](https://statementpack.shihaoeth.site/?utm_source=github_oss&utm_medium=repo_pages&utm_campaign=quality_wave_4)

## License

[MIT](LICENSE)
