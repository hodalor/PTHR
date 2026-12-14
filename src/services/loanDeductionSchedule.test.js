const test = require('node:test');
const assert = require('node:assert/strict');
const {
  applyManualLoanDeduction,
  deductionDateForMonth,
  normalizeLoanDeductionSchedule,
  postLoanDeduction,
  recordManualLoanDeduction,
  resolveLoanMonthDeduction,
  summarizeLoanMonthDeductions,
} = require('./payrollAutoGenerate');

function matches(row, query) {
  if (!query || Object.keys(query).length === 0) {
    return true;
  }
  if (query.$or) {
    return query.$or.some((part) => matches(row, part));
  }
  return Object.entries(query).every(([key, expected]) => {
    if (expected instanceof RegExp) {
      return expected.test(String(row[key] ?? ''));
    }
    return row[key] === expected;
  });
}

function createMemoryDb({ loans = [], payroll = [], employees = [] } = {}) {
  const data = {
    loanRecords: loans,
    payrollRecords: payroll,
    employees,
  };
  let sequence = 1;
  const collection = (name) => {
    const rows = data[name];
    return {
      async findOne(query) {
        return rows.find((row) => matches(row, query)) || null;
      },
      find(query) {
        return {
          async toArray() {
            return rows.filter((row) => matches(row, query));
          },
        };
      },
      async updateOne(query, update) {
        const row = rows.find((item) => matches(item, query));
        if (!row) {
          return { matchedCount: 0 };
        }
        Object.assign(row, update.$set || {});
        return { matchedCount: 1 };
      },
      async insertOne(doc) {
        const copy = { ...doc, _id: doc._id || `mem-${sequence}` };
        sequence += 1;
        rows.push(copy);
        return { insertedId: copy._id };
      },
    };
  };
  return { collection, data };
}

const oscarLoan = () => ({
  _id: 'loan-oscar',
  id: 'LON-OSCAR',
  employee: 'Oscar',
  employeeId: 'EBK-OSCAR',
  type: 'Salary Advance',
  status: 'Active',
  amount: 2000,
  balance: 2000,
  monthlyInstallment: 400,
  salaryDeductionMode: 'fixed',
  salaryDeductionValue: 400,
  tenorMonths: 5,
  issuedOn: '2025-11-01',
  deductionDayOfMonth: 30,
});

test('February uses the last day when the deduction day is 30 or 31', () => {
  assert.equal(deductionDateForMonth(2025, 1, 31), '2025-02-28');
  assert.equal(deductionDateForMonth(2025, 1, 30), '2025-02-28');
  assert.equal(deductionDateForMonth(2024, 1, 30), '2024-02-29');
  const scheduled = normalizeLoanDeductionSchedule({
    amount: 600,
    balance: 600,
    monthlyInstallment: 300,
    tenorMonths: 2,
    issuedOn: '2025-01-31',
    deductionDayOfMonth: 31,
    status: 'Active',
  });
  assert.equal(scheduled.deductionStartDate, '2025-01-31');
  assert.equal(scheduled.deductionDayOfMonth, 31);
  assert.equal(scheduled.deductionEndDate, '2025-02-28');
  assert.equal(normalizeLoanDeductionSchedule({ issuedOn: '2025-11-01', monthlyInstallment: 100, amount: 100 }).deductionDayOfMonth, 30);
});

test('a month before the deduction start is not deducted, even when explicit', () => {
  const loan = normalizeLoanDeductionSchedule({
    ...oscarLoan(),
    deductionStartDate: '2025-11-01',
  });
  const beforeStart = resolveLoanMonthDeduction(loan, {}, '2025-10', {
    asOfDate: '2026-12-14',
    explicit: true,
  });
  assert.equal(beforeStart.apply, false);
  const inWindow = resolveLoanMonthDeduction(loan, {}, '2025-11', {
    asOfDate: '2025-11-10',
    explicit: false,
  });
  assert.equal(inWindow.apply, false);
  const explicit = resolveLoanMonthDeduction(loan, {}, '2025-11', {
    asOfDate: '2025-11-10',
    explicit: true,
  });
  assert.equal(explicit.apply, true);
  assert.equal(explicit.amount, 400);
  assert.equal(explicit.date, '2025-11-30');
});

test('the same loan and month is not deducted twice', () => {
  let loan = oscarLoan();
  const first = resolveLoanMonthDeduction(loan, {}, '2025-11', { asOfDate: '2025-11-30', explicit: false });
  loan = postLoanDeduction(loan, { month: '2025-11', date: first.date, amount: first.amount, source: 'auto' });
  assert.equal(loan.balance, 1600);
  const again = resolveLoanMonthDeduction(loan, {}, '2025-11', { asOfDate: '2026-12-14', explicit: true });
  assert.equal(again.alreadyPosted, true);
  assert.equal(again.amount, 400);
  const reposted = postLoanDeduction(loan, { month: '2025-11', date: first.date, amount: again.amount, source: 'auto' });
  assert.equal(reposted.balance, 1600);
  assert.equal(reposted.deductionHistory.filter((entry) => entry.month === '2025-11').length, 1);
  const endDate = normalizeLoanDeductionSchedule(reposted).deductionEndDate;
  assert.equal(endDate, '2026-03-30');
});

test('multiple loans sum into one payslip deduction', () => {
  const employee = { id: 'EBK-SOL', basicPay: 3000 };
  const loans = [
    {
      _id: 'a',
      id: 'LON-A',
      employeeId: 'EBK-SOL',
      type: 'Salary Advance',
      status: 'Active',
      amount: 800,
      balance: 800,
      monthlyInstallment: 200,
      tenorMonths: 4,
      issuedOn: '2025-11-01',
      deductionDayOfMonth: 30,
    },
    {
      _id: 'b',
      id: 'LON-B',
      employeeId: 'EBK-SOL',
      type: 'Medical Loan',
      status: 'Approved',
      amount: 900,
      balance: 900,
      monthlyInstallment: 300,
      tenorMonths: 3,
      issuedOn: '2025-11-01',
      deductionDayOfMonth: 31,
    },
  ];
  const summary = summarizeLoanMonthDeductions(loans, employee, '2025-11', {
    asOfDate: '2025-11-10',
    explicit: true,
  });
  assert.equal(summary.total, 500);
  assert.equal(summary.breakdown.length, 2);
  assert.deepEqual(summary.breakdown.map((line) => line.loanId).sort(), ['LON-A', 'LON-B']);
  assert.equal(summary.mutations.length, 2);
});

test('backdating a locked payslip updates the loan line and net pay without wiping earnings', async () => {
  const db = createMemoryDb({
    loans: [oscarLoan()],
    employees: [{ _id: 'emp-oscar', id: 'EBK-OSCAR', fullName: 'Oscar', basicPay: 5000 }],
    payroll: [
      {
        _id: 'pay-oscar-nov',
        id: 'PAY-OSCAR-2025-11',
        employeeId: 'EBK-OSCAR',
        employee: 'Oscar',
        payrollMonth: '2025-11',
        month: '2025-11',
        status: 'Paid',
        basicPay: '5000.00',
        transportAllowance: '600.00',
        grossPay: '5600.00',
        totalEarnings: '5600.00',
        napsaDeduction: '100.00',
        totalDeductions: '100.00',
        loanDeduction: '0.00',
        netPayable: '5500.00',
      },
    ],
  });
  let generated = 0;
  const first = await recordManualLoanDeduction(db, {
    recordId: 'LON-OSCAR',
    month: '2025-11',
    date: '2025-11-30',
    asOfDate: '2026-12-14',
    generatePayroll: async () => {
      generated += 1;
    },
  });
  assert.equal(first.status, 200);
  assert.equal(generated, 0);
  assert.equal(first.body.loan.balance, 1600);
  assert.equal(first.body.loan.deductionHistory[0].source, 'backdate');
  assert.equal(first.body.loan.deductionHistory[0].month, '2025-11');
  assert.equal(first.body.loan.deductionHistory[0].payrollId, 'PAY-OSCAR-2025-11');
  assert.equal(first.body.payroll.loanDeduction, '400.00');
  assert.equal(first.body.payroll.totalDeductions, '500.00');
  assert.equal(first.body.payroll.netPayable, '5100.00');
  assert.equal(first.body.payroll.loanDeductionBackdated, true);
  assert.equal(first.body.payroll.basicPay, '5000.00');
  assert.equal(first.body.payroll.transportAllowance, '600.00');
  assert.equal(first.body.payroll.status, 'Paid');

  const second = await recordManualLoanDeduction(db, {
    recordId: 'LON-OSCAR',
    month: '2025-11',
    asOfDate: '2026-12-14',
    generatePayroll: async () => {
      generated += 1;
    },
  });
  assert.equal(second.status, 200);
  assert.equal(second.body.loan.balance, 1600);
  assert.equal(second.body.loan.deductionHistory.length, 1);
  assert.equal(second.body.payroll.netPayable, '5100.00');
  assert.equal(generated, 0);
});

test('a missing payslip is created and a future deduction day is included when the month is explicit', async () => {
  const db = createMemoryDb({
    loans: [oscarLoan()],
    employees: [{ _id: 'emp-oscar', id: 'EBK-OSCAR', fullName: 'Oscar', basicPay: 5000 }],
    payroll: [],
  });
  const calls = [];
  const result = await recordManualLoanDeduction(db, {
    recordId: 'LON-OSCAR',
    month: '2025-12',
    asOfDate: '2025-12-01',
    generatePayroll: async (database, options) => {
      calls.push(options);
      await database.collection('payrollRecords').insertOne({
        id: 'PAY-OSCAR-2025-12',
        employeeId: 'EBK-OSCAR',
        payrollMonth: '2025-12',
        month: '2025-12',
        status: 'Draft',
        basicPay: '5000.00',
        totalEarnings: '5000.00',
        totalDeductions: '0.00',
        loanDeduction: '0.00',
        netPayable: '5000.00',
      });
    },
  });
  assert.equal(result.status, 200);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].explicitLoanDeduction, true);
  assert.equal(calls[0].payrollMonth, '2025-12');
  assert.equal(result.body.loan.deductionHistory[0].month, '2025-12');
  assert.equal(result.body.loan.deductionHistory[0].date, '2025-12-30');
  assert.equal(result.body.payroll.loanDeduction, '400.00');
  assert.equal(result.body.payroll.netPayable, '4600.00');
  assert.equal(result.body.payroll.basicPay, '5000.00');
  const scheduledOnly = resolveLoanMonthDeduction(oscarLoan(), {}, '2025-12', {
    asOfDate: '2025-12-01',
    explicit: false,
  });
  assert.equal(scheduledOnly.apply, false);
});

test('manual amount adjusts an existing month by the delta and can close the loan', () => {
  const loan = applyManualLoanDeduction(oscarLoan(), {
    month: '2025-11',
    amount: 400,
    asOfDate: '2026-12-14',
  });
  const adjusted = applyManualLoanDeduction(loan, {
    month: '2025-11',
    amount: 500,
    asOfDate: '2026-12-14',
  });
  assert.equal(adjusted.balance, 1500);
  assert.equal(adjusted.deductionHistory.length, 1);
  const payoff = applyManualLoanDeduction(
    { ...oscarLoan(), balance: 100, amount: 100, monthlyInstallment: 100, tenorMonths: 1 },
    { month: '2025-11', amount: 100, asOfDate: '2026-12-14' }
  );
  assert.equal(payoff.balance, 0);
  assert.equal(payoff.status, 'Closed');
});
