import assert from 'node:assert/strict';
import test from 'node:test';
import { reconcileTrustAccount } from '../src/index.js';

function fixture() {
  return {
    statementDate: '2026-11-30',
    statementBalanceCents: 1_000_000,
    checkbookBalanceCents: 1_050_000,
    depositsInTransit: [{ id: 'D-1', date: '2026-11-30', amountCents: 125_000 }],
    outstandingChecks: [
      { id: 'C-1', date: '2026-06-03', amountCents: 50_000 },
      { id: 'C-2', date: '2026-06-04', amountCents: 25_000 },
    ],
    matterLedgers: [
      { id: 'M-101', balanceCents: 1_055_000 },
      { id: 'M-102', balanceCents: -5_000 },
    ],
  };
}

test('reconciles adjusted bank, the independent checkbook, and signed matter balances', () => {
  const { totals, proof } = reconcileTrustAccount(fixture());
  assert.deepEqual(totals, {
    statementBalanceCents: 1_000_000n,
    depositsInTransitCents: 125_000n,
    outstandingChecksCents: 75_000n,
    adjustedBankBalanceCents: 1_050_000n,
    checkbookBalanceCents: 1_050_000n,
    matterLedgerTotalCents: 1_050_000n,
  });
  assert.deepEqual(proof, {
    adjustedBankMinusCheckbookCents: 0n,
    checkbookMinusMatterLedgersCents: 0n,
    adjustedBankMinusMatterLedgersCents: 0n,
    tiesOut: true,
  });
});

test('surfaces a negative matter and a 180-day check even when the three totals tie', () => {
  const { needsReview, negativeMatters, staleChecks, negativeControlBalances } = reconcileTrustAccount(fixture());
  assert.equal(needsReview, true);
  assert.deepEqual(negativeMatters, [{ id: 'M-102', balanceCents: -5_000n }]);
  assert.deepEqual(staleChecks, [{ id: 'C-1', date: '2026-06-03', amountCents: 50_000n, ageDays: 180 }]);
  assert.deepEqual(negativeControlBalances, []);
});

test('flags a bank statement overdraft even when deposits in transit make the three totals tie', () => {
  const result = reconcileTrustAccount({
    statementDate: '2026-11-30',
    statementBalanceCents: -100,
    checkbookBalanceCents: 100,
    depositsInTransit: [{ id: 'D-1', date: '2026-11-30', amountCents: 200 }],
    matterLedgers: [{ id: 'M-101', balanceCents: 100 }],
  });
  assert.equal(result.totals.adjustedBankBalanceCents, 100n);
  assert.equal(result.proof.tiesOut, true);
  assert.equal(result.needsReview, true);
  assert.equal(result.bankStatementOverdraft, true);
});

test('keeps stale items in the adjustment and supports an inclusive custom age', () => {
  const result = reconcileTrustAccount({ ...fixture(), staleCheckDays: 179 });
  assert.deepEqual(result.staleChecks.map(row => row.ageDays), [180, 179]);
  assert.equal(result.proof.tiesOut, true);
});

test('shows both mismatches when the adjusted bank equals the matter total but checkbook differs', () => {
  const { proof, needsReview } = reconcileTrustAccount({ ...fixture(), checkbookBalanceCents: 1_050_001 });
  assert.deepEqual(proof, {
    adjustedBankMinusCheckbookCents: -1n,
    checkbookMinusMatterLedgersCents: 1n,
    adjustedBankMinusMatterLedgersCents: 0n,
    tiesOut: false,
  });
  assert.equal(needsReview, true);
});

test('detects a one-cent matter mismatch with a balanced bank and checkbook', () => {
  const input = fixture();
  input.matterLedgers[0].balanceCents++;
  const { proof } = reconcileTrustAccount(input);
  assert.equal(proof.adjustedBankMinusCheckbookCents, 0n);
  assert.equal(proof.checkbookMinusMatterLedgersCents, -1n);
  assert.equal(proof.tiesOut, false);
});

test('handles a clean zero-balance close and leap day', () => {
  const result = reconcileTrustAccount({
    statementDate: '2024-02-29', statementBalanceCents: 0, checkbookBalanceCents: 0,
  });
  assert.equal(result.proof.tiesOut, true);
  assert.equal(result.needsReview, false);
});

test('flags negative control balances and preserves large exact values', () => {
  const balance = -9_007_199_254_740_993n;
  const result = reconcileTrustAccount({
    statementDate: '2026-11-30', statementBalanceCents: balance,
    checkbookBalanceCents: balance, matterLedgers: [{ id: 'A', balanceCents: balance }],
  });
  assert.equal(result.proof.tiesOut, true);
  assert.equal(result.needsReview, true);
  assert.equal(result.totals.matterLedgerTotalCents, balance);
  assert.deepEqual(result.negativeControlBalances, [
    'adjustedBankBalanceCents', 'checkbookBalanceCents', 'matterLedgerTotalCents',
  ]);
});

test('rejects impossible dates, timestamps, and items after the statement cutoff', () => {
  const input = fixture();
  for (const value of ['2026-02-29', '2026-2-01', '2026-11-30T00:00:00Z', '0000-01-01', null]) {
    assert.throws(() => reconcileTrustAccount({ ...input, statementDate: value }), /statementDate/);
  }
  const row = { ...input.outstandingChecks[0], date: '2026-12-01' };
  assert.throws(() => reconcileTrustAccount({ ...input, outstandingChecks: [row] }), /after statementDate/);
  assert.throws(() => reconcileTrustAccount({ ...input, depositsInTransit: [{ ...row, date: '2026-11-31' }] }), /date/);
});

test('rejects nonpositive amounts, malformed balances, duplicates, and invalid stale ages', () => {
  const input = fixture();
  for (const amountCents of [0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1, '100']) {
    assert.throws(() => reconcileTrustAccount({ ...input, outstandingChecks: [{ ...input.outstandingChecks[0], amountCents }] }), /amountCents/);
  }
  assert.throws(() => reconcileTrustAccount({ ...input, checkbookBalanceCents: NaN }), /checkbookBalanceCents/);
  assert.throws(() => reconcileTrustAccount({ ...input, staleCheckDays: 0 }), /staleCheckDays/);
  assert.throws(() => reconcileTrustAccount({ ...input, staleCheckDays: 1.5 }), /staleCheckDays/);
  assert.throws(() => reconcileTrustAccount({ ...input, matterLedgers: [...input.matterLedgers, input.matterLedgers[0]] }), /duplicate/);
  assert.throws(() => reconcileTrustAccount({ ...input, outstandingChecks: [input.outstandingChecks[0], input.outstandingChecks[0]] }), /duplicate/);
  assert.throws(() => reconcileTrustAccount({ ...input, depositsInTransit: [{ ...input.depositsInTransit[0], id: '' }] }), /id/);
  assert.throws(() => reconcileTrustAccount({ ...input, matterLedgers: {} }), /array/);
  assert.throws(() => reconcileTrustAccount({ ...input, matterLedgers: [null] }), /object/);
});
