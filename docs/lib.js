const DAY_MS = 86_400_000;

function cents(value, field) {
  if (typeof value !== 'bigint' && !Number.isSafeInteger(value)) {
    throw new TypeError(`${field} must be integer cents (safe Number or BigInt)`);
  }
  return BigInt(value);
}

function record(value, field) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new TypeError(`${field} must be an object`);
  }
  return value;
}

function rows(value, field) {
  if (!Array.isArray(value)) throw new TypeError(`${field} must be an array`);
  return value;
}

function uniqueId(value, seen, field) {
  if (typeof value !== 'string' || !value || value !== value.trim()) {
    throw new TypeError(`${field} must be a nonempty, trimmed string`);
  }
  if (seen.has(value)) throw new RangeError(`${field} is a duplicate`);
  seen.add(value);
  return value;
}

function dayNumber(value, field) {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !value.startsWith('0000')) {
    const timestamp = Date.parse(`${value}T00:00:00.000Z`);
    if (Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === value) {
      return timestamp / DAY_MS;
    }
  }
  throw new RangeError(`${field} must be a valid YYYY-MM-DD date`);
}

function adjustmentRows(entries, field, cutoff) {
  const seen = new Set();
  return Array.from(rows(entries, field), (row, index) => {
    const path = `${field}[${index}]`;
    const { id, date, amountCents } = record(row, path);
    uniqueId(id, seen, `${path}.id`);
    const ageDays = cutoff - dayNumber(date, `${path}.date`);
    if (ageDays < 0) throw new RangeError(`${path}.date falls after statementDate`);
    const amount = cents(amountCents, `${path}.amountCents`);
    if (amount <= 0n) throw new RangeError(`${path}.amountCents must be positive`);
    return { id, date, amountCents: amount, ageDays };
  });
}

/** Tie out three independently supplied period-end records and report exceptions. */
export function reconcileTrustAccount(input) {
  const {
    statementDate, statementBalanceCents, checkbookBalanceCents, staleCheckDays = 180,
    depositsInTransit = [], outstandingChecks = [], matterLedgers = [],
  } = record(input, 'reconciliation');
  const cutoff = dayNumber(statementDate, 'statementDate');
  if (!Number.isSafeInteger(staleCheckDays) || staleCheckDays < 1) {
    throw new RangeError('staleCheckDays must be a positive safe integer');
  }
  const statement = cents(statementBalanceCents, 'statementBalanceCents');
  const bankStatementOverdraft = statement < 0n;
  const checkbook = cents(checkbookBalanceCents, 'checkbookBalanceCents');

  const deposits = adjustmentRows(depositsInTransit, 'depositsInTransit', cutoff);
  const checks = adjustmentRows(outstandingChecks, 'outstandingChecks', cutoff);
  const depositsInTransitCents = deposits.reduce((sum, row) => sum + row.amountCents, 0n);
  const outstandingChecksCents = checks.reduce((sum, row) => sum + row.amountCents, 0n);
  const adjustedBankBalanceCents = statement + depositsInTransitCents - outstandingChecksCents;
  const staleChecks = checks.filter(row => row.ageDays >= staleCheckDays);

  const matterIds = new Set();
  const negativeMatters = [];
  let matterLedgerTotalCents = 0n;
  for (const [index, row] of rows(matterLedgers, 'matterLedgers').entries()) {
    const field = `matterLedgers[${index}]`;
    const { id, balanceCents } = record(row, field);
    uniqueId(id, matterIds, `${field}.id`);
    const balance = cents(balanceCents, `${field}.balanceCents`);
    matterLedgerTotalCents += balance;
    if (balance < 0n) negativeMatters.push({ id, balanceCents: balance });
  }

  const adjustedBankMinusCheckbookCents = adjustedBankBalanceCents - checkbook;
  const checkbookMinusMatterLedgersCents = checkbook - matterLedgerTotalCents;
  const adjustedBankMinusMatterLedgersCents = adjustedBankBalanceCents - matterLedgerTotalCents;
  const tiesOut = adjustedBankMinusCheckbookCents === 0n && checkbookMinusMatterLedgersCents === 0n;
  const totals = {
    statementBalanceCents: statement,
    depositsInTransitCents,
    outstandingChecksCents,
    adjustedBankBalanceCents,
    checkbookBalanceCents: checkbook,
    matterLedgerTotalCents,
  };
  const negativeControlBalances = [
    'adjustedBankBalanceCents', 'checkbookBalanceCents', 'matterLedgerTotalCents',
  ].filter(field => totals[field] < 0n);

  return {
    statementDate,
    staleCheckDays,
    totals,
    proof: {
      adjustedBankMinusCheckbookCents,
      checkbookMinusMatterLedgersCents,
      adjustedBankMinusMatterLedgersCents,
      tiesOut,
    },
    bankStatementOverdraft,
    negativeMatters,
    staleChecks,
    negativeControlBalances,
    needsReview: !tiesOut || bankStatementOverdraft || negativeMatters.length > 0 || staleChecks.length > 0
      || negativeControlBalances.length > 0,
  };
}
