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
  const balance = Math.max(0, toNumberValue(loan?.balance ?? loan?.amount));
  if (balance > 0) {
    amount = Math.min(amount, balance);
  }
  return roundMoney(amount);
}

async function computeLoanDeductionSummary(db, { employeeIds = null, employees = [] } = {}) {
  const query = {
    status: { $in: ['Active', 'active', 'Approved', 'approved'] },
  };
  if (Array.isArray(employeeIds) && employeeIds.length > 0) {
    query.employeeId = { $in: employeeIds.map((id) => new RegExp(`^${escapeRegex(id)}$`, 'i')) };
  }
  const loans = await db
    .collection('loanRecords')
    .find(query, {
      projection: {
        employeeId: 1,
        employee: 1,
        type: 1,
        amount: 1,
        balance: 1,
        monthlyInstallment: 1,
        salaryDeductionMode: 1,
        salaryDeductionValue: 1,
        status: 1,
      },
    })
    .toArray();
  const employeeById = new Map(
    (Array.isArray(employees) ? employees : []).map((employee) => [String(employee.id || '').trim().toUpperCase(), employee])
  );
  const summary = new Map();
  loans.forEach((loan) => {
    const key = String(loan.employeeId || '').trim().toUpperCase();
    if (!key) {
      return;
    }
    const employee = employeeById.get(key) || {};
    const amount = computeLoanInstallmentAmount(loan, employee);
    if (!(amount > 0)) {
      return;
    }
    const current = summary.get(key) || { total: 0, breakdown: [] };
    current.total = roundMoney(current.total + amount);
    current.breakdown.push({
      label: String(loan.type || 'Loan').trim() || 'Loan',
      amount,
      loanId: String(loan.id || ''),
    });
    summary.set(key, current);
  });
  return summary;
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
  const activeEmployees = employees.filter(isEmployeeActiveForPayroll);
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
      skippedExisting += 1;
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
};
