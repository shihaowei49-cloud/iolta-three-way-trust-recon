import { reconcileTrustAccount } from './lib.js';

const byId = id => document.getElementById(id);
const field = (row, name) => row.querySelector(`[name="${name}"]`);
const form = byId('calculator');
const status = byId('status');
const report = byId('report');
const groups = {
  deposits: { template: 'adjustment-template', label: 'deposit' },
  checks: { template: 'adjustment-template', label: 'check' },
  matters: { template: 'matter-template', label: 'matter' },
};

function markEdited() {
  status.textContent = 'Inputs changed. Reconcile balances to refresh the proof.';
  status.dataset.state = '';
  report.hidden = true;
}

function addRow(group, values) {
  const { template, label } = groups[group];
  const row = byId(template).content.firstElementChild.cloneNode(true);
  for (const [key, value] of Object.entries(values)) field(row, key).value = value;
  const remove = row.querySelector('.remove');
  remove.textContent = `Remove ${label}`;
  remove.addEventListener('click', () => {
    row.remove();
    document.querySelector(`[data-add="${group}"]`).focus();
    markEdited();
  });
  byId(group).append(row);
  return field(row, 'id');
}

function parseCents(value, label) {
  const match = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(value.trim());
  if (!match) throw new Error(`${label} needs a number with up to two decimal places, e.g. 1250.00.`);
  const [, sign, whole, fraction = ''] = match;
  return BigInt(sign + whole + fraction.padEnd(2, '0'));
}

function dollars(cents) {
  const absolute = cents < 0n ? -cents : cents;
  return `${cents < 0n ? '-' : ''}$${(absolute / 100n).toLocaleString('en-US')}.${String(absolute % 100n).padStart(2, '0')}`;
}

function appendText(parent, tag, value) {
  const node = document.createElement(tag);
  node.textContent = value;
  parent.append(node);
}

function renderAmounts(id, values) {
  const list = byId(id);
  list.replaceChildren();
  for (const [label, value] of values) {
    const row = document.createElement('div');
    appendText(row, 'dt', label);
    appendText(row, 'dd', dollars(value));
    list.append(row);
  }
}

function render(result) {
  const {
    totals, proof, needsReview, bankStatementOverdraft, negativeMatters, staleChecks, negativeControlBalances,
  } = result;
  status.textContent = 'All three balances tie at the cent.';
  if (!proof.tiesOut) status.textContent = 'The three balances differ. See the signed differences below.';
  else if (needsReview) status.textContent += ' Review the exceptions below.';
  status.dataset.state = needsReview ? 'review' : '';
  byId('adjusted').textContent = dollars(totals.adjustedBankBalanceCents);
  renderAmounts('totals', [
    ['Bank statement balance', totals.statementBalanceCents],
    ['Deposits in transit (+)', totals.depositsInTransitCents],
    ['Outstanding checks (-)', totals.outstandingChecksCents],
    ['Trust checkbook balance', totals.checkbookBalanceCents],
    ['Total of client matter balances', totals.matterLedgerTotalCents],
  ]);
  renderAmounts('proof', [
    ['Adjusted bank minus checkbook', proof.adjustedBankMinusCheckbookCents],
    ['Checkbook minus matter total', proof.checkbookMinusMatterLedgersCents],
    ['Adjusted bank minus matter total', proof.adjustedBankMinusMatterLedgersCents],
  ]);
  const issues = byId('issues');
  issues.replaceChildren();
  if (bankStatementOverdraft) {
    appendText(issues, 'li', `Bank statement overdraft before adjustments (${dollars(totals.statementBalanceCents)}).`);
  }
  for (const matter of negativeMatters) {
    appendText(issues, 'li', `Matter ${matter.id} has a negative balance of ${dollars(matter.balanceCents)}.`);
  }
  for (const check of staleChecks) {
    appendText(issues, 'li', `Check ${check.id} dated ${check.date} is ${check.ageDays} days old (${dollars(check.amountCents)} outstanding).`);
  }
  const controlLabels = {
    adjustedBankBalanceCents: 'Adjusted bank',
    checkbookBalanceCents: 'Checkbook',
    matterLedgerTotalCents: 'Matter total',
  };
  for (const key of negativeControlBalances) {
    appendText(issues, 'li', `${controlLabels[key]} is negative (${dollars(totals[key])}).`);
  }
  issues.hidden = issues.children.length === 0;
  report.hidden = false;
}

function adjustments(group) {
  return Array.from(byId(group).children, (row, index) => ({
    id: field(row, 'id').value,
    date: field(row, 'date').value,
    amountCents: parseCents(field(row, 'amount').value, `${groups[group].label} ${index + 1} amount`),
  }));
}

function calculate() {
  try {
    const days = byId('stale').value.trim();
    if (!/^\d+$/.test(days)) throw new Error('Enter a whole number of days for the stale-check threshold.');
    render(reconcileTrustAccount({
      statementDate: byId('cutoff').value,
      statementBalanceCents: parseCents(byId('statement').value, 'Bank statement balance'),
      checkbookBalanceCents: parseCents(byId('checkbook').value, 'Checkbook balance'),
      staleCheckDays: Number(days),
      depositsInTransit: adjustments('deposits'),
      outstandingChecks: adjustments('checks'),
      matterLedgers: Array.from(byId('matters').children, (row, index) => ({
        id: field(row, 'id').value,
        balanceCents: parseCents(field(row, 'balance').value, `Matter ${index + 1} closing balance`),
      })),
    }));
  } catch (error) {
    status.textContent = error.message;
    status.dataset.state = 'review';
    report.hidden = true;
  }
}

function loadExample(example) {
  byId('cutoff').value = '2026-11-30';
  byId('stale').value = '180';
  byId('statement').value = '10000.00';
  byId('checkbook').value = example === 'mismatch' ? '10500.01' : '10500.00';
  for (const group of Object.keys(groups)) byId(group).replaceChildren();
  addRow('deposits', { id: 'D-1', date: '2026-11-30', amount: '1250' });
  addRow('checks', { id: 'C-1', date: example === 'exceptions' ? '2026-06-03' : '2026-06-05', amount: '500' });
  addRow('checks', { id: 'C-2', date: '2026-06-04', amount: '250' });
  addRow('matters', { id: 'M-101', balance: example === 'exceptions' ? '10550' : '10450' });
  addRow('matters', { id: 'M-102', balance: example === 'exceptions' ? '-50' : '50' });
  calculate();
}

for (const button of form.querySelectorAll('[data-add]')) {
  button.addEventListener('click', () => {
    const group = button.dataset.add;
    const defaults = group === 'matters' ? { id: '', balance: '0' } : { id: '', date: byId('cutoff').value, amount: '0' };
    addRow(group, defaults).focus();
    markEdited();
  });
}
for (const button of form.querySelectorAll('[data-case]')) {
  button.addEventListener('click', () => loadExample(button.dataset.case));
}
form.addEventListener('input', markEdited);
form.addEventListener('submit', event => {
  event.preventDefault();
  calculate();
});
loadExample('exceptions');
