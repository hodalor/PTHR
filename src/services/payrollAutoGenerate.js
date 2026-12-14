/**
 * Tenant-scoped payroll auto-generation.
 * Period is defined by startDay/endDay (1-31). If startDay > endDay the cycle
 * crosses months (e.g. 26 → 25). On the end day, draft payroll rows are created
 * for active employees that do not already have a row for that period.
 * Generated rows remain fully editable via the normal payroll module APIs.
 */

function toNumberValue(value) {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : 0;
}

function roundMoney(value) {
  return Math.round((toNumberValue(value) + Number.EPSILON) * 100) / 100;
}

function clampDay(value, fallback) {
  const day = Math.round(Number(value));
  if (!Number.isFinite(day)) {
    return fallback;
  }
  return Math.max(1, Math.min(31, day));
}

function normalizePayrollAutoGenerate(source = {}) {
  return {
    enabled: Boolean(source.enabled),
    periodStartDay: clampDay(source.periodStartDay, 1),
    periodEndDay: clampDay(source.periodEndDay, 30),
    runHourUtc: Math.max(0, Math.min(23, Math.round(Number(source.runHourUtc) || 0))),
  };
}

function daysInMonth(year, monthIndex) {
  return new Date(year, monthIndex + 1, 0).getDate();
}

function isoDateFromParts(year, monthIndex, day) {
  const safeDay = Math.min(day, daysInMonth(year, monthIndex));
  return `${year}-${String(monthIndex + 1).padStart(2, '0')}-${String(safeDay).padStart(2, '0')}`;
}

function parseIsoDate(value) {
  const match = String(value || '')
    .slice(0, 10)
    .match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) {
    return null;
  }
  return {
    year: Number(match[1]),
    monthIndex: Number(match[2]) - 1,
    day: Number(match[3]),
  };
}

/**
 * Resolve the payroll period that ends on `asOfDate` when today matches end day.
 * Returns null when asOfDate is not the configured end day.
 */
function resolvePeriodEndingOn(asOfDate, config) {
  const parsed = parseIsoDate(asOfDate);
  if (!parsed) {
    return null;
  }
  const { enabled, periodStartDay, periodEndDay } = normalizePayrollAutoGenerate(config);
  if (!enabled) {
    return null;
  }
  const endDayThisMonth = Math.min(periodEndDay, daysInMonth(parsed.year, parsed.monthIndex));
  if (parsed.day !== endDayThisMonth) {
    return null;
  }

  let startYear = parsed.year;
  let startMonthIndex = parsed.monthIndex;
  if (periodStartDay > periodEndDay) {
    startMonthIndex -= 1;
    if (startMonthIndex < 0) {
      startMonthIndex = 11;
      startYear -= 1;
    }
  }

  const periodStart = isoDateFromParts(startYear, startMonthIndex, periodStartDay);
  const periodEnd = isoDateFromParts(parsed.year, parsed.monthIndex, periodEndDay);
  const payrollMonth = `${parsed.year}-${String(parsed.monthIndex + 1).padStart(2, '0')}`;
  const periodKey = `${periodStart}_${periodEnd}`;

  return {
    periodStart,
    periodEnd,
    payrollMonth,
    periodKey,
  };
}

function resolvePeriodForMonth(payrollMonth, config) {
  const match = String(payrollMonth || '').trim().match(/^(\d{4})-(\d{2})$/);
  if (!match) {
    return null;
  }
  const year = Number(match[1]);
  const monthIndex = Number(match[2]) - 1;
  const normalized = normalizePayrollAutoGenerate({ ...config, enabled: true });
  const asOfDate = isoDateFromParts(year, monthIndex, normalized.periodEndDay);
  return resolvePeriodEndingOn(asOfDate, normalized);
}

function isLockedPayrollStatus(status) {
  const normalized = String(status || '').trim().toLowerCase();
  return ['paid', 'posted', 'final', 'finalized', 'closed'].includes(normalized);
}

function escapeRegex(value) {
  return String(value || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const MONTH_NAMES = [
  'january',
  'february',
  'march',
  'april',
  'may',
  'june',
  'july',
  'august',
  'september',
  'october',
  'november',
  'december',
];

function toMonthValue(value) {
  const normalized = String(value || '').trim();
  if (/^\d{4}-\d{2}/.test(normalized) && !/^\d{4}-[A-Za-z]/.test(normalized)) {
    return normalized.slice(0, 7);
  }
  const formatted = normalized.match(/^(\d{4})-([A-Za-z]+)$/) || null;
  if (formatted) {
    const monthIndex = MONTH_NAMES.indexOf(formatted[2].toLowerCase());
    return monthIndex >= 0 ? `${formatted[1]}-${String(monthIndex + 1).padStart(2, '0')}` : '';
  }
  const legacy = normalized.match(/^([A-Za-z]+)\s+(\d{4})$/);
  if (legacy) {
    const monthIndex = MONTH_NAMES.indexOf(legacy[1].toLowerCase());
    return monthIndex >= 0 ? `${legacy[2]}-${String(monthIndex + 1).padStart(2, '0')}` : '';
  }
  return '';
}

function resolvePayrollRowPeriod(row) {
  const start = String(row?.periodStart || '').slice(0, 10);
  const end = String(row?.periodEnd || '').slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(start) && /^\d{4}-\d{2}-\d{2}$/.test(end)) {
    return { periodStart: start, periodEnd: end };
  }
  const month = toMonthValue(row?.payrollMonth || row?.month || row?.period);
  if (!month) {
    return null;
  }
  const [year, monthNumber] = month.split('-').map(Number);
  return {
    periodStart: `${month}-01`,
    periodEnd: isoDateFromParts(year, monthNumber - 1, 31),
  };
}

function calcStatutory(mode, value, basicPay, grossPay) {
  const numeric = Math.max(0, Number(value) || 0);
  if (mode === 'percent-gross') {
    return (grossPay * numeric) / 100;
  }
  if (mode === 'percent-basic') {
    return (basicPay * numeric) / 100;
  }
  return numeric;
}

function isEmployeeActiveForPayroll(employee) {
  const status = String(employee?.status || '').trim().toLowerCase();
  const stage = String(employee?.employmentState || '').trim().toLowerCase();
  const blocked = new Set(['inactive', 'stopped', 'stoped', 'fired', 'resigned', 'terminated', 'expired']);
  return !blocked.has(status) && !blocked.has(stage);
}

const emptyAttendanceSummary = () => ({
  lateDeduction: 0,
  lateMinutes: 0,
  noClockInPenalty: 0,
  noClockOutPenalty: 0,
  absentPenalty: 0,
  absentDays: 0,
});

async function computeMisconductSummary(db, { periodStart, periodEnd, employeeIds = null }) {
  const query = {
    date: { $gte: periodStart, $lte: periodEnd },
    status: { $nin: ['Waived', 'waived', 'Cancelled', 'cancelled'] },
  };
  if (Array.isArray(employeeIds) && employeeIds.length > 0) {
    query.employeeId = { $in: employeeIds.map((id) => new RegExp(`^${escapeRegex(id)}$`, 'i')) };
  }
  const rows = await db
    .collection('misconductRecords')
    .find(query, { projection: { employeeId: 1, employee: 1, ruleName: 1, amount: 1, date: 1 } })
    .toArray();
  const summary = new Map();
  rows.forEach((row) => {
    const key = String(row.employeeId || '').trim().toUpperCase();
    const amount = Math.max(0, toNumberValue(row.amount));
    if (!key || amount <= 0) {
      return;
    }
    const current = summary.get(key) || { total: 0, lines: new Map() };
    const label = String(row.ruleName || 'Misconduct').trim() || 'Misconduct';
    const line = current.lines.get(label) || { label, count: 0, amount: 0 };
    line.count += 1;
    line.amount += amount;
    current.lines.set(label, line);
    current.total += amount;
    summary.set(key, current);
  });
  return new Map(
    [...summary.entries()].map(([key, value]) => [
      key,
      {
        total: roundMoney(value.total),
        breakdown: [...value.lines.values()].map((line) => ({
          label: line.label,
          count: line.count,
          amount: roundMoney(line.amount),
        })),
      },
    ])
  );
}

function computeLoanInstallmentAmount(loan, employee = {}) {
  const mode = String(loan?.salaryDeductionMode || loan?.deductionMode || 'fixed').trim().toLowerCase();
  const value = Math.max(
    0,
    toNumberValue(loan?.salaryDeductionValue ?? loan?.deductionValue ?? loan?.monthlyInstallment)
  );
  const basicPay = Math.max(0, toNumberValue(employee.basicPay));
  const grossPay =
    basicPay +
    toNumberValue(employee.monthlyBonuses) +
    toNumberValue(employee.transportAllowance) +
    toNumberValue(employee.housingAllowance) +
    toNumberValue(employee.foodAllowance);
  let amount = value;
  if (mode === 'percent-basic' || mode === 'percent_of_basic') {
    amount = (basicPay * value) / 100;
  } else if (mode === 'percent-gross' || mode === 'percent_of_gross') {
    amount = (grossPay * value) / 100;
  }
  const installment = Math.max(0, toNumberValue(loan?.monthlyInstallment));
  if (!(amount > 0) && installment > 0) {
    amount = installment;
  }
  const explicitBalance = !(
    loan?.balance === undefined ||
    loan?.balance === null ||
    String(loan.balance).trim() === ''
  );
  const balance = explicitBalance
    ? Math.max(0, toNumberValue(loan.balance))
    : Math.max(0, toNumberValue(loan?.amount));
  if (explicitBalance && balance <= 0) {
    return 0;
  }
  if (balance > 0) {
    amount = Math.min(amount, balance);
  }
  return roundMoney(amount);
}

function normalizeIsoDateOnly(value) {
  const textValue = String(value || '').trim().slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(textValue) ? textValue : '';
}

function normalizeDeductionDay(value) {
  if (value === undefined || value === null || String(value).trim() === '') {
    return 30;
  }
  const day = Math.round(Number(value));
  if (!Number.isFinite(day)) {
    return 30;
  }
  return Math.max(1, Math.min(31, day));
}

function deductionDateForMonth(year, monthIndex, deductionDayOfMonth) {
  return isoDateFromParts(year, monthIndex, normalizeDeductionDay(deductionDayOfMonth));
}

function addCalendarMonths(year, monthIndex, count) {
  const shifted = new Date(year, monthIndex + count, 1);
  return { year: shifted.getFullYear(), monthIndex: shifted.getMonth() };
}

function listDeductionHistory(loan) {
  if (!Array.isArray(loan?.deductionHistory)) {
    return [];
  }
  return loan.deductionHistory
    .filter((entry) => /^\d{4}-\d{2}$/.test(String(entry?.month || '').slice(0, 7)))
    .map((entry) => ({
      month: String(entry.month).slice(0, 7),
      date: normalizeIsoDateOnly(entry.date),
      amount: roundMoney(entry.amount),
      payrollId: String(entry.payrollId || ''),
      source: ['auto', 'manual', 'backdate'].includes(entry.source) ? entry.source : 'manual',
    }));
}

function findDeductionHistoryEntry(loan, month) {
  const target = String(month || '').slice(0, 7);
  return listDeductionHistory(loan).find((entry) => entry.month === target) || null;
}

function loanOutstandingBalance(loan) {
  if (loan?.balance === undefined || loan?.balance === null || String(loan.balance).trim() === '') {
    return Math.max(0, toNumberValue(loan?.amount));
  }
  return Math.max(0, toNumberValue(loan.balance));
}

function scheduledInstallmentSeed(loan) {
  const monthly = toNumberValue(loan?.monthlyInstallment);
  if (monthly > 0) {
    return monthly;
  }
  const mode = String(loan?.salaryDeductionMode || loan?.deductionMode || 'fixed').trim().toLowerCase();
  const value = toNumberValue(loan?.salaryDeductionValue ?? loan?.deductionValue);
  if (value > 0 && (mode === 'fixed' || mode === 'amount' || mode === '')) {
    return value;
  }
  return 0;
}

function schedulePrincipal(loan) {
  const amount = toNumberValue(loan?.amount);
  const restored = roundMoney(
    loanOutstandingBalance(loan) +
      listDeductionHistory(loan).reduce((sum, entry) => roundMoney(sum + toNumberValue(entry.amount)), 0)
  );
  return restored || amount;
}

function scheduledInstallmentCount(loan) {
  const tenor = Number(loan?.tenorMonths);
  if (Number.isFinite(tenor) && tenor > 0) {
    return Math.round(tenor);
  }
  const installment = scheduledInstallmentSeed(loan);
  const numerator = schedulePrincipal(loan);
  if (!(installment > 0) || !(numerator > 0)) {
    return 0;
  }
  return Math.ceil(numerator / installment);
}

function normalizeLoanDeductionSchedule(loan) {
  const source = loan || {};
  const deductionStartDate = normalizeIsoDateOnly(source.deductionStartDate) || normalizeIsoDateOnly(source.issuedOn);
  const deductionDayOfMonth = normalizeDeductionDay(source.deductionDayOfMonth);
  const count = scheduledInstallmentCount(source);
  let deductionEndDate = '';
  const start = parseIsoDate(deductionStartDate);
  if (start && count > 0) {
    const end = addCalendarMonths(start.year, start.monthIndex, count - 1);
    deductionEndDate = deductionDateForMonth(end.year, end.monthIndex, deductionDayOfMonth);
  }
  return {
    ...source,
    deductionStartDate,
    deductionDayOfMonth,
    deductionEndDate,
    deductionHistory: listDeductionHistory(source),
  };
}

function isLoanCountableStatus(status) {
  const normalized = String(status || '').trim().toLowerCase();
  return normalized === 'active' || normalized === 'approved';
}

function isMonthInDeductionWindow(loan, payrollMonth) {
  const scheduled = normalizeLoanDeductionSchedule(loan);
  const month = String(payrollMonth || '').slice(0, 7);
  const startMonth = String(scheduled.deductionStartDate || '').slice(0, 7);
  const endMonth = String(scheduled.deductionEndDate || '').slice(0, 7);
  if (!/^\d{4}-\d{2}$/.test(month) || !/^\d{4}-\d{2}$/.test(startMonth) || !/^\d{4}-\d{2}$/.test(endMonth)) {
    return false;
  }
  return month >= startMonth && month <= endMonth;
}

function hasDeductionDayArrived(loan, payrollMonth, asOfDate) {
  const month = String(payrollMonth || '').slice(0, 7);
  const match = month.match(/^(\d{4})-(\d{2})$/);
  if (!match) {
    return false;
  }
  const deductionDate = deductionDateForMonth(Number(match[1]), Number(match[2]) - 1, loan?.deductionDayOfMonth);
  const today = String(asOfDate || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(today)) {
    return false;
  }
  return deductionDate <= today;
}

function resolveLoanMonthDeduction(loan, employee, payrollMonth, options = {}) {
  const scheduled = normalizeLoanDeductionSchedule(loan);
  const month = String(payrollMonth || '').slice(0, 7);
  if (!/^\d{4}-\d{2}$/.test(month)) {
    return { apply: false, amount: 0, alreadyPosted: false };
  }
  const existing = findDeductionHistoryEntry(scheduled, month);
  if (existing && toNumberValue(existing.amount) > 0) {
    return {
      apply: true,
      amount: roundMoney(existing.amount),
      alreadyPosted: true,
      date: existing.date,
      source: existing.source || 'auto',
    };
  }
  if (!isMonthInDeductionWindow(scheduled, month)) {
    return { apply: false, amount: 0, alreadyPosted: false };
  }
  if (!options.explicit && !hasDeductionDayArrived(scheduled, month, options.asOfDate)) {
    return { apply: false, amount: 0, alreadyPosted: false };
  }
  const amount = computeLoanInstallmentAmount(scheduled, employee || {});
  if (!(amount > 0)) {
    return { apply: false, amount: 0, alreadyPosted: false };
  }
  const [year, monthNumber] = month.split('-').map(Number);
  return {
    apply: true,
    amount,
    alreadyPosted: false,
    date: deductionDateForMonth(year, monthNumber - 1, scheduled.deductionDayOfMonth),
    source: 'auto',
  };
}

function postLoanDeduction(loan, { month, date, amount, payrollId, source } = {}) {
  const scheduled = normalizeLoanDeductionSchedule(loan);
  const monthKey = String(month || '').slice(0, 7);
  const history = listDeductionHistory(scheduled).map((entry) => ({ ...entry }));
  const index = history.findIndex((entry) => entry.month === monthKey);
  const previous = index >= 0 ? roundMoney(history[index].amount) : 0;
  const nextAmount = roundMoney(amount);
  const entry = {
    month: monthKey,
    date: normalizeIsoDateOnly(date),
    amount: nextAmount,
    payrollId: String(payrollId || (index >= 0 ? history[index].payrollId : '') || ''),
    source: source || (index >= 0 ? history[index].source : '') || 'auto',
  };
  if (index >= 0) {
    history[index] = { ...history[index], ...entry };
  } else {
    history.push(entry);
  }
  const delta = roundMoney(nextAmount - previous);
  const balance = roundMoney(Math.max(0, loanOutstandingBalance(scheduled) - delta));
  const next = {
    ...scheduled,
    deductionHistory: history,
    balance,
  };
  if (balance <= 0) {
    next.status = 'Closed';
  } else if (String(scheduled.status || '').trim().toLowerCase() === 'closed') {
    next.status = 'Active';
  }
  return next;
}

function applyManualLoanDeduction(loan, { month, date, amount, payrollId, employee, asOfDate } = {}) {
  const monthKey = String(month || '').trim().slice(0, 7);
  if (!/^\d{4}-\d{2}$/.test(monthKey)) {
    throw new Error('month must be YYYY-MM');
  }
  const scheduled = normalizeLoanDeductionSchedule(loan);
  const existing = findDeductionHistoryEntry(scheduled, monthKey);
  const previous = existing ? roundMoney(existing.amount) : 0;
  const available = roundMoney(loanOutstandingBalance(scheduled) + previous);
  if (!(available > 0)) {
    throw new Error('This loan has no remaining balance to deduct');
  }
  let nextAmount;
  if (amount === undefined || amount === null || String(amount).trim() === '') {
    nextAmount = computeLoanInstallmentAmount({ ...scheduled, balance: available }, employee || {});
  } else {
    nextAmount = roundMoney(amount);
  }
  nextAmount = roundMoney(Math.min(nextAmount, available));
  if (!(nextAmount > 0)) {
    throw new Error('Deduction amount must be greater than zero');
  }
  const [year, monthNumber] = monthKey.split('-').map(Number);
  const deductionDate = normalizeIsoDateOnly(date) || deductionDateForMonth(year, monthNumber - 1, scheduled.deductionDayOfMonth);
  const today = String(asOfDate || new Date().toISOString().slice(0, 10)).slice(0, 10);
  const source = monthKey < today.slice(0, 7) || deductionDate < today ? 'backdate' : 'manual';
  return postLoanDeduction(scheduled, {
    month: monthKey,
    date: deductionDate,
    amount: nextAmount,
    payrollId,
    source,
  });
}

function summarizeLoanMonthDeductions(loans, employee, payrollMonth, options = {}) {
  const month = String(payrollMonth || '').slice(0, 7);
  const breakdown = [];
  const mutations = [];
  let total = 0;
  (Array.isArray(loans) ? loans : []).forEach((loan) => {
    const existing = findDeductionHistoryEntry(loan, month);
    if (!isLoanCountableStatus(loan?.status) && !(existing && toNumberValue(existing.amount) > 0)) {
      return;
    }
    const decision = resolveLoanMonthDeduction(loan, employee, month, options);
    if (!decision.apply || !(decision.amount > 0)) {
      return;
    }
    total = roundMoney(total + decision.amount);
    breakdown.push({
      label: String(loan?.type || 'Loan').trim() || 'Loan',
      amount: decision.amount,
      loanId: String(loan?.id || ''),
      month,
      date: decision.date || '',
    });
    if (!decision.alreadyPosted && loan?._id) {
      const posted = postLoanDeduction(loan, {
        month,
        date: decision.date,
        amount: decision.amount,
        payrollId: options.payrollId || '',
        source: 'auto',
      });
      mutations.push({
        _id: loan._id,
        id: loan.id,
        employeeKey: String(loan.employeeId || '').trim().toUpperCase(),
        month,
        balance: posted.balance,
        status: posted.status,
        deductionStartDate: posted.deductionStartDate,
        deductionDayOfMonth: posted.deductionDayOfMonth,
        deductionEndDate: posted.deductionEndDate,
        deductionHistory: posted.deductionHistory,
      });
    }
  });
  return { total: roundMoney(total), breakdown, mutations };
}

function patchPayrollLoanDeduction(row, { loanDeduction, loanBreakdown, markBackdated } = {}) {
  const oldLoan = toNumberValue(row?.loanDeduction);
  const nextLoan = roundMoney(loanDeduction);
  const totalDeductions = roundMoney(toNumberValue(row?.totalDeductions) - oldLoan + nextLoan);
  const earnings = toNumberValue(row?.totalEarnings ?? row?.grossPay ?? row?.basicPay);
  const netPayable = Math.max(0, roundMoney(earnings - totalDeductions));
  const patch = {
    loanDeduction: nextLoan.toFixed(2),
    loanBreakdown: Array.isArray(loanBreakdown) ? loanBreakdown : [],
    totalDeductions: totalDeductions.toFixed(2),
    netPayable: netPayable.toFixed(2),
  };
  if (markBackdated) {
    patch.loanDeductionBackdated = true;
  }
  return patch;
}

function selectPayrollRowForMonth(rows, month) {
  const target = String(month || '').slice(0, 7);
  return (Array.isArray(rows) ? rows : []).find((row) => toMonthValue(row?.payrollMonth || row?.month || row?.period) === target) || null;
}

async function persistLoanDeductionMutations(db, mutations, payrollId) {
  const nowIso = new Date().toISOString();
  for (const mutation of mutations || []) {
    if (!mutation?._id) {
      continue;
    }
    const history = (Array.isArray(mutation.deductionHistory) ? mutation.deductionHistory : []).map((entry) => {
      if (payrollId && entry?.month === mutation.month && !entry.payrollId) {
        return { ...entry, payrollId: String(payrollId) };
      }
      return entry;
    });
    await db.collection('loanRecords').updateOne(
      { _id: mutation._id },
      {
        $set: {
          deductionHistory: history,
          balance: mutation.balance,
          status: mutation.status,
          deductionStartDate: mutation.deductionStartDate,
          deductionDayOfMonth: mutation.deductionDayOfMonth,
          deductionEndDate: mutation.deductionEndDate,
          updatedAt: nowIso,
        },
      }
    );
  }
}

async function computeLoanDeductionSummary(db, { employeeIds = null, employees = [], payrollMonth = '', asOfDate = '', explicit = false } = {}) {
  const month = String(payrollMonth || '').slice(0, 7);
  const summary = new Map();
  summary.loanMutations = [];
  if (!/^\d{4}-\d{2}$/.test(month)) {
    return summary;
  }
  const query = {
    $or: [
      { status: { $in: ['Active', 'active', 'Approved', 'approved'] } },
      { 'deductionHistory.month': month },
    ],
  };
  if (Array.isArray(employeeIds) && employeeIds.length > 0) {
    query.employeeId = { $in: employeeIds.map((id) => new RegExp(`^${escapeRegex(id)}$`, 'i')) };
  }
  const loans = await db.collection('loanRecords').find(query).toArray();
  const employeeById = new Map(
    (Array.isArray(employees) ? employees : []).map((employee) => [String(employee.id || '').trim().toUpperCase(), employee])
  );
  const loansByEmployee = new Map();
  loans.forEach((loan) => {
    const key = String(loan.employeeId || '').trim().toUpperCase();
    if (!key) {
      return;
    }
    const bucket = loansByEmployee.get(key) || [];
    bucket.push(loan);
    loansByEmployee.set(key, bucket);
  });
  loansByEmployee.forEach((employeeLoans, key) => {
    const result = summarizeLoanMonthDeductions(employeeLoans, employeeById.get(key) || {}, month, { asOfDate, explicit });
    if (result.breakdown.length > 0) {
      summary.set(key, { total: result.total, breakdown: result.breakdown });
    }
    summary.loanMutations.push(...result.mutations);
  });
  return summary;
}

async function recordManualLoanDeduction(db, options = {}) {
  const month = String(options.month || '').trim().slice(0, 7);
  if (!/^\d{4}-\d{2}$/.test(month)) {
    return { status: 400, body: { error: 'month must be YYYY-MM' } };
  }
  const recordId = String(options.recordId || '').trim();
  if (!recordId) {
    return { status: 400, body: { error: 'Loan id is required' } };
  }
  const loan = await db.collection('loanRecords').findOne({ id: recordId });
  if (!loan) {
    return { status: 404, body: { error: 'Loan not found' } };
  }
  const status = String(loan.status || '').trim().toLowerCase();
  const historyHasMonth = Boolean(findDeductionHistoryEntry(loan, month));
  if (!isLoanCountableStatus(status) && !historyHasMonth) {
    return { status: 400, body: { error: 'Only Active or Approved loans can take deductions' } };
  }
  const employeeId = String(loan.employeeId || '').trim();
  if (!employeeId) {
    return { status: 400, body: { error: 'Loan is missing an employee id' } };
  }
  const employeeRegex = new RegExp(`^${escapeRegex(employeeId)}$`, 'i');
  const employee = await db.collection('employees').findOne({
    $or: [{ id: employeeRegex }, { employeeId: employeeRegex }],
  });
  let updatedLoan;
  try {
    updatedLoan = applyManualLoanDeduction(loan, {
      month,
      date: options.date,
      amount: options.amount,
      employee: employee || {},
      asOfDate: options.asOfDate,
    });
  } catch (error) {
    return { status: 400, body: { error: error instanceof Error ? error.message : 'Invalid deduction' } };
  }
  const nowIso = new Date().toISOString();
  await db.collection('loanRecords').updateOne(
    { _id: loan._id },
    {
      $set: {
        deductionHistory: updatedLoan.deductionHistory,
        balance: updatedLoan.balance,
        status: updatedLoan.status,
        deductionStartDate: updatedLoan.deductionStartDate,
        deductionDayOfMonth: updatedLoan.deductionDayOfMonth,
        deductionEndDate: updatedLoan.deductionEndDate,
        updatedAt: nowIso,
      },
    }
  );

  let payrollRows = await db.collection('payrollRecords').find({ employeeId: employeeRegex }).toArray();
  let payroll = selectPayrollRowForMonth(payrollRows, month);
  if (!payroll && typeof options.generatePayroll === 'function') {
    await options.generatePayroll(db, {
      payrollMonth: month,
      force: true,
      explicitLoanDeduction: true,
      updateExisting: true,
      employeeIds: [employeeId],
      asOfDate: options.asOfDate,
    });
    payrollRows = await db.collection('payrollRecords').find({ employeeId: employeeRegex }).toArray();
    payroll = selectPayrollRowForMonth(payrollRows, month);
  }
  if (!payroll) {
    return { status: 409, body: { error: 'No payroll row exists for this employee and month.' } };
  }

  const freshLoans = await db.collection('loanRecords').find({ employeeId: employeeRegex }).toArray();
  const summary = summarizeLoanMonthDeductions(freshLoans, employee || {}, month, {
    asOfDate: options.asOfDate || nowIso.slice(0, 10),
    explicit: false,
  });
  const otherMutations = summary.mutations.filter((mutation) => String(mutation.id || '') !== String(loan.id || ''));
  if (otherMutations.length > 0) {
    await persistLoanDeductionMutations(db, otherMutations, payroll.id);
  }

  const locked = isLockedPayrollStatus(payroll.status);
  const asOfMonth = String(options.asOfDate || nowIso).slice(0, 7);
  const postedEntry = findDeductionHistoryEntry(updatedLoan, month);
  const patch = patchPayrollLoanDeduction(payroll, {
    loanDeduction: summary.total,
    loanBreakdown: summary.breakdown,
    markBackdated: locked || month < asOfMonth || postedEntry?.source === 'backdate',
  });
  await db.collection('payrollRecords').updateOne({ _id: payroll._id }, { $set: { ...patch, updatedAt: nowIso } });

  const savedBeforeStamp = await db.collection('loanRecords').findOne({ id: recordId });
  const stampedHistory = listDeductionHistory(savedBeforeStamp).map((entry) =>
    entry.month === month ? { ...entry, payrollId: String(payroll.id || '') } : entry
  );
  await db.collection('loanRecords').updateOne(
    { _id: loan._id },
    { $set: { deductionHistory: stampedHistory, updatedAt: nowIso } }
  );

  const savedLoan = await db.collection('loanRecords').findOne({ id: recordId });
  const savedPayroll = await db.collection('payrollRecords').findOne({ _id: payroll._id });
  return { status: 200, body: { ok: true, loan: savedLoan, payroll: savedPayroll } };
}

function buildDeductionFields({
  attendance,
  misconduct,
  napsaDeduction,
  nhimaDeduction,
  taxDeduction,
  otherDeduction,
  loanDeduction,
  loanBreakdown,
  totalEarnings,
}) {
  const late = roundMoney(attendance.lateDeduction);
  const noClockIn = roundMoney(attendance.noClockInPenalty);
  const noClockOut = roundMoney(attendance.noClockOutPenalty);
  const absent = roundMoney(attendance.absentPenalty);
  const totalAttendancePenalty = roundMoney(late + noClockIn + noClockOut + absent);
  const misconductDeduction = roundMoney(misconduct?.total);
  const resolvedLoanDeduction = roundMoney(loanDeduction);
  const totalDeductions = roundMoney(
    toNumberValue(napsaDeduction) +
      toNumberValue(nhimaDeduction) +
      toNumberValue(taxDeduction) +
      toNumberValue(otherDeduction) +
      resolvedLoanDeduction +
      totalAttendancePenalty +
      misconductDeduction
  );
  return {
    lateMinutes: String(Math.max(0, Math.round(toNumberValue(attendance.lateMinutes)))),
    lateDeduction: late.toFixed(2),
    noClockInPenalty: noClockIn.toFixed(2),
    noClockOutPenalty: noClockOut.toFixed(2),
    absentPenalty: absent.toFixed(2),
    absentDays: String(Math.max(0, toNumberValue(attendance.absentDays))),
    totalAttendancePenalty: totalAttendancePenalty.toFixed(2),
    misconductDeduction: misconductDeduction.toFixed(2),
    misconductBreakdown: Array.isArray(misconduct?.breakdown) ? misconduct.breakdown : [],
    loanDeduction: resolvedLoanDeduction.toFixed(2),
    loanBreakdown: Array.isArray(loanBreakdown) ? loanBreakdown : [],
    totalDeductions: totalDeductions.toFixed(2),
    netPayable: Math.max(0, roundMoney(toNumberValue(totalEarnings) - totalDeductions)).toFixed(2),
  };
}

function buildPayrollRecordForEmployee({
  employee,
  period,
  attendance,
  misconduct,
  loan = null,
  workingDays,
  statutoryRules,
  nowIso,
  otherDeduction = 0,
  existing = null,
}) {
  const basicPay = toNumberValue(employee.basicPay);
  const monthlyBonuses = toNumberValue(employee.monthlyBonuses);
  const transportAllowance = toNumberValue(employee.transportAllowance);
  const housingAllowance = toNumberValue(employee.housingAllowance);
  const foodAllowance = toNumberValue(employee.foodAllowance);
  const grossPay = basicPay + monthlyBonuses + transportAllowance + housingAllowance + foodAllowance;
  const napsaDeduction = calcStatutory(statutoryRules?.napsaMode || 'percent-basic', statutoryRules?.napsaValue, basicPay, grossPay);
  const nhimaDeduction = calcStatutory(statutoryRules?.nhimaMode || 'percent-basic', statutoryRules?.nhimaValue, basicPay, grossPay);
  const taxMinAmount = Math.max(0, Number(statutoryRules?.taxMinAmount) || 0);
  const taxDeduction =
    grossPay >= taxMinAmount
      ? calcStatutory(statutoryRules?.taxMode || 'percent-basic', statutoryRules?.taxValue, basicPay, grossPay)
      : 0;
  const resolvedOtherDeduction = Math.max(0, toNumberValue(otherDeduction));
  const totalEarnings = grossPay;
  const recordId =
    String(existing?.id || '').trim() ||
    `PAY-AUTO-${String(employee.id || 'EMP').replace(/[^A-Za-z0-9]/g, '')}-${period.periodKey}`;

  return {
    id: recordId,
    employee: String(employee.fullName || ''),
    employeeId: String(employee.id || ''),
    month: period.payrollMonth,
    payrollMonth: period.payrollMonth,
    period: period.payrollMonth,
    periodStart: period.periodStart,
    periodEnd: period.periodEnd,
    periodKey: period.periodKey,
    taxId: String(employee.taxId || ''),
    pensionId: String(employee.pensionId || ''),
    nhimaNumber: String(employee.nhimaNumber || ''),
    accessAccount: String(employee.accessAccount || ''),
    mobileMoneyNumber: String(employee.mobileMoneyNumber || ''),
    mobileMoneyNetwork: String(employee.mobileMoneyNetwork || ''),
    mobileMoneyName: String(employee.mobileMoneyName || ''),
    bankName: String(employee.bankName || ''),
    bankAccountName: String(employee.bankAccountName || ''),
    bankAccountNumber: String(employee.bankAccountNumber || ''),
    basicPay: basicPay.toFixed(2),
    monthlyBonuses: monthlyBonuses.toFixed(2),
    transportAllowance: transportAllowance.toFixed(2),
    housingAllowance: housingAllowance.toFixed(2),
    foodAllowance: foodAllowance.toFixed(2),
    workingDays: String(workingDays || 26),
    napsaDeduction: napsaDeduction.toFixed(2),
    nhimaDeduction: nhimaDeduction.toFixed(2),
    taxDeduction: taxDeduction.toFixed(2),
    otherDeduction: resolvedOtherDeduction.toFixed(2),
    overtimeEarnings: '0.00',
    grossPay: grossPay.toFixed(2),
    totalEarnings: totalEarnings.toFixed(2),
    ...buildDeductionFields({
      attendance,
      misconduct,
      napsaDeduction,
      nhimaDeduction,
      taxDeduction,
      otherDeduction: resolvedOtherDeduction,
      loanDeduction: loan?.total || 0,
      loanBreakdown: loan?.breakdown || [],
      totalEarnings,
    }),
    status: String(existing?.status || 'Draft').trim() || 'Draft',
    autoGenerated: true,
    source: existing?.source || 'auto-generate',
    createdAt: existing?.createdAt || nowIso,
    updatedAt: nowIso,
  };
}

async function legacyAttendanceSummary(db, { periodStart, periodEnd }) {
  const [attendanceRows, adjustmentRows] = await Promise.all([
    db.collection('attendanceTime').find(
      { date: { $gte: periodStart, $lte: periodEnd } },
      { projection: { employeeId: 1, employee: 1, deductionAmount: 1, lateMinutes: 1 } }
    ).toArray(),
    db.collection('attendancePenaltyAdjustments').find(
      { date: { $gte: periodStart, $lte: periodEnd } },
      { projection: { employeeId: 1, employee: 1, clearedAmount: 1 } }
    ).toArray(),
  ]);
  const summary = new Map();
  attendanceRows.forEach((row) => {
    const key = String(row.employeeId || '').trim().toUpperCase();
    if (!key) {
      return;
    }
    const current = summary.get(key) || emptyAttendanceSummary();
    current.lateDeduction += Math.max(0, toNumberValue(row.deductionAmount));
    current.lateMinutes += Math.max(0, toNumberValue(row.lateMinutes));
    summary.set(key, current);
  });
  adjustmentRows.forEach((row) => {
    const key = String(row.employeeId || '').trim().toUpperCase();
    const current = summary.get(key);
    if (current) {
      current.lateDeduction = Math.max(0, current.lateDeduction - Math.max(0, toNumberValue(row.clearedAmount)));
    }
  });
  return summary;
}

async function generatePayrollForTenantDb(db, options = {}) {
  const asOfDate = String(options.asOfDate || new Date().toISOString().slice(0, 10)).slice(0, 10);
  const payrollMonthInput = String(options.payrollMonth || '').trim();
  const force = Boolean(options.force);
  const updateExisting = options.updateExisting !== false;
  const computeAttendanceSummary =
    typeof options.computeAttendanceSummary === 'function' ? options.computeAttendanceSummary : legacyAttendanceSummary;
  const attendanceSettingsRecord = await db.collection('appSettings').findOne({ _id: 'attendance-rules' });
  const generalSettingsRecord = await db.collection('appSettings').findOne({ _id: 'general-settings' });
  const attendanceSettings = attendanceSettingsRecord?.value || {};
  const generalSettings = generalSettingsRecord?.value || {};
  const autoConfig = normalizePayrollAutoGenerate(generalSettings.payrollAutoGenerate || {});

  let period = null;
  if (/^\d{4}-\d{2}$/.test(payrollMonthInput)) {
    period = resolvePeriodForMonth(payrollMonthInput, autoConfig);
  } else {
    period = resolvePeriodEndingOn(asOfDate, autoConfig);
    if (!period && force) {
      const parsed = parseIsoDate(asOfDate);
      if (parsed) {
        period = resolvePeriodEndingOn(
          isoDateFromParts(parsed.year, parsed.monthIndex, autoConfig.periodEndDay),
          { ...autoConfig, enabled: true }
        );
      }
    }
  }
  if (!period) {
    return {
      skipped: true,
      reason: 'Could not resolve payroll period. Select a month or set the company period end day.',
      created: 0,
      updated: 0,
      skippedExisting: 0,
    };
  }

  const runMarkerId = `payroll-auto:${period.periodKey}`;
  const existingRun = await db.collection('appSettings').findOne({ _id: runMarkerId });
  if (existingRun && !force && !payrollMonthInput) {
    return { skipped: true, reason: 'Already generated for this period', created: 0, updated: 0, skippedExisting: 0, period };
  }

  const employees = await db.collection('employees').find({}).toArray();
  let activeEmployees = employees.filter(isEmployeeActiveForPayroll);
  if (Array.isArray(options.employeeIds) && options.employeeIds.length > 0) {
    const allowed = new Set(options.employeeIds.map((id) => String(id || '').trim().toUpperCase()).filter(Boolean));
    activeEmployees = activeEmployees.filter((employee) => allowed.has(String(employee.id || '').trim().toUpperCase()));
  }
  const [attendanceSummary, misconductSummary, loanSummary] = await Promise.all([
    computeAttendanceSummary(db, {
      periodStart: period.periodStart,
      periodEnd: period.periodEnd,
      employees: activeEmployees,
    }),
    computeMisconductSummary(db, { periodStart: period.periodStart, periodEnd: period.periodEnd }),
    computeLoanDeductionSummary(db, {
      employeeIds: activeEmployees.map((employee) => employee.id),
      employees: activeEmployees,
      payrollMonth: period.payrollMonth,
      asOfDate,
      explicit: Boolean(options.explicitLoanDeduction) || Boolean(payrollMonthInput),
    }),
  ]);

  const workingDays = Math.max(1, Number(attendanceSettings.payrollWorkingDays) || 26);
  const statutoryRules = generalSettings.statutoryRules || {};
  const nowIso = new Date().toISOString();
  let created = 0;
  let updated = 0;
  let skippedExisting = 0;

  for (const employee of activeEmployees) {
    const employeeId = String(employee.id || '').trim();
    if (!employeeId) {
      continue;
    }
    const existing = await db.collection('payrollRecords').findOne({
      employeeId,
      $or: [
        { periodKey: period.periodKey },
        { payrollMonth: period.payrollMonth },
        { month: period.payrollMonth },
      ],
    });
    if (existing && isLockedPayrollStatus(existing.status)) {
      const explicitMonth = Boolean(payrollMonthInput) || Boolean(options.explicitLoanDeduction);
      const summaryKey = employeeId.toUpperCase();
      const loan = loanSummary.get(summaryKey) || null;
      if (explicitMonth && loan && toNumberValue(loan.total) > 0) {
        const patch = patchPayrollLoanDeduction(existing, {
          loanDeduction: loan.total,
          loanBreakdown: loan.breakdown,
          markBackdated: true,
        });
        await db.collection('payrollRecords').updateOne(
          { _id: existing._id },
          { $set: { ...patch, updatedAt: nowIso } }
        );
        const loanMutations = (loanSummary.loanMutations || []).filter(
          (mutation) => mutation.employeeKey === summaryKey
        );
        if (loanMutations.length > 0) {
          await persistLoanDeductionMutations(db, loanMutations, existing.id);
        }
        updated += 1;
      } else {
        skippedExisting += 1;
      }
      continue;
    }
    if (existing && !updateExisting) {
      skippedExisting += 1;
      continue;
    }

    const summaryKey = employeeId.toUpperCase();
    const record = buildPayrollRecordForEmployee({
      employee,
      period,
      attendance: attendanceSummary.get(summaryKey) || emptyAttendanceSummary(),
      misconduct: misconductSummary.get(summaryKey) || null,
      loan: loanSummary.get(summaryKey) || null,
      workingDays,
      statutoryRules,
      nowIso,
      otherDeduction: existing ? toNumberValue(existing.otherDeduction) : 0,
      existing,
    });

    if (existing) {
      const { _id, ...recordWithoutId } = record;
      await db.collection('payrollRecords').updateOne({ _id: existing._id }, { $set: recordWithoutId });
      updated += 1;
    } else {
      await db.collection('payrollRecords').insertOne(record);
      created += 1;
    }
    const loanMutations = (loanSummary.loanMutations || []).filter((mutation) => mutation.employeeKey === summaryKey);
    if (loanMutations.length > 0) {
      await persistLoanDeductionMutations(db, loanMutations, record.id);
    }
  }

  await db.collection('appSettings').updateOne(
    { _id: runMarkerId },
    {
      $set: {
        value: {
          periodKey: period.periodKey,
          periodStart: period.periodStart,
          periodEnd: period.periodEnd,
          payrollMonth: period.payrollMonth,
          created,
          updated,
          skippedExisting,
          completedAt: nowIso,
        },
        updatedAt: nowIso,
      },
      $setOnInsert: { createdAt: nowIso },
    },
    { upsert: true }
  );

  return { skipped: false, created, updated, skippedExisting, period };
}

/**
 * Re-apply attendance penalties, penalty clearances and misconduct to every open
 * (not paid/posted) payroll row of one employee whose period covers `date`.
 * Earnings and statutory amounts on the row are kept as they are.
 */
async function recalculateOpenPayrollForEmployee(db, { employeeId, date, computeAttendanceSummary } = {}) {
  const normalizedEmployeeId = String(employeeId || '').trim();
  const normalizedDate = String(date || '').slice(0, 10);
  if (!normalizedEmployeeId || !/^\d{4}-\d{2}-\d{2}$/.test(normalizedDate)) {
    return { updated: 0 };
  }
  const employeeRegex = new RegExp(`^${escapeRegex(normalizedEmployeeId)}$`, 'i');
  const [payrollRows, employee] = await Promise.all([
    db.collection('payrollRecords').find({ employeeId: employeeRegex }).toArray(),
    db.collection('employees').findOne({ $or: [{ id: employeeRegex }, { employeeId: employeeRegex }] }),
  ]);
  const summaryFn =
    typeof computeAttendanceSummary === 'function' ? computeAttendanceSummary : legacyAttendanceSummary;
  let updated = 0;
  for (const row of payrollRows) {
    if (isLockedPayrollStatus(row.status)) {
      continue;
    }
    const period = resolvePayrollRowPeriod(row);
    if (!period || normalizedDate < period.periodStart || normalizedDate > period.periodEnd) {
      continue;
    }
    const summaryKey = String(employee?.id || normalizedEmployeeId).toUpperCase();
    const [attendanceSummary, misconductSummary, loanSummary] = await Promise.all([
      summaryFn(db, { ...period, employees: employee ? [employee] : [] }),
      computeMisconductSummary(db, { ...period, employeeIds: [normalizedEmployeeId] }),
      computeLoanDeductionSummary(db, {
        employeeIds: [normalizedEmployeeId],
        employees: employee ? [employee] : [],
        payrollMonth: toMonthValue(row.payrollMonth || row.month || row.period) || normalizedDate.slice(0, 7),
        asOfDate: new Date().toISOString().slice(0, 10),
        explicit: false,
      }),
    ]);
    const totalEarnings = toNumberValue(row.totalEarnings || row.grossPay || row.basicPay);
    const loan = loanSummary.get(summaryKey) || null;
    const fields = buildDeductionFields({
      attendance: attendanceSummary.get(summaryKey) || emptyAttendanceSummary(),
      misconduct: misconductSummary.get(summaryKey) || null,
      napsaDeduction: row.napsaDeduction,
      nhimaDeduction: row.nhimaDeduction,
      taxDeduction: row.taxDeduction,
      otherDeduction: row.otherDeduction,
      loanDeduction: loan?.total || 0,
      loanBreakdown: loan?.breakdown || [],
      totalEarnings,
    });
    await db.collection('payrollRecords').updateOne(
      { _id: row._id },
      { $set: { ...fields, updatedAt: new Date().toISOString() } }
    );
    await persistLoanDeductionMutations(db, loanSummary.loanMutations || [], row.id);
    updated += 1;
  }
  return { updated };
}

async function runPayrollAutoGenerateForAllTenants(masterDb, getTenantDatabase, options = {}) {
  const tenants = await masterDb.collection('tenants').find({ status: 'active' }).toArray();
  const tenantIds = ['master', ...tenants.map((tenant) => String(tenant.tenantId || '').trim()).filter(Boolean)];
  const uniqueTenantIds = Array.from(new Set(tenantIds));
  const results = [];

  for (const tenantId of uniqueTenantIds) {
    try {
      const context = await getTenantDatabase(masterDb, tenantId);
      const result = await generatePayrollForTenantDb(context.db, options);
      results.push({ tenantId, ...result });
    } catch (error) {
      results.push({
        tenantId,
        skipped: true,
        reason: error instanceof Error ? error.message : 'Failed',
        created: 0,
        skippedExisting: 0,
      });
    }
  }

  return results;
}

module.exports = {
  normalizePayrollAutoGenerate,
  resolvePeriodEndingOn,
  resolvePeriodForMonth,
  resolvePayrollRowPeriod,
  generatePayrollForTenantDb,
  recalculateOpenPayrollForEmployee,
  runPayrollAutoGenerateForAllTenants,
  isLockedPayrollStatus,
  buildDeductionFields,
  computeLoanDeductionSummary,
  computeLoanInstallmentAmount,
  normalizeLoanDeductionSchedule,
  deductionDateForMonth,
  resolveLoanMonthDeduction,
  postLoanDeduction,
  applyManualLoanDeduction,
  summarizeLoanMonthDeductions,
  patchPayrollLoanDeduction,
  recordManualLoanDeduction,
  selectPayrollRowForMonth,
};
