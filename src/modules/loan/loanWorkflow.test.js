import {
  canRoleAccessLoanStage,
  computeLoanSalaryDeduction,
  deductionDateForMonth,
  deriveLoanWorkflowStatus,
  getLoanTabsForRole,
  normalizeLoanDeductionSchedule,
} from './loanWorkflow';

describe('loan graded approval flow', () => {
  test('moves Department → Manager → HR → Active', () => {
    expect(
      deriveLoanWorkflowStatus({
        departmentApproval: 'Pending',
        managerApproval: 'Pending',
        hrApproval: 'Pending',
      })
    ).toBe('Pending Department');
    expect(
      deriveLoanWorkflowStatus({
        departmentApproval: 'Approved',
        managerApproval: 'Pending',
        hrApproval: 'Pending',
      })
    ).toBe('Pending Manager');
    expect(
      deriveLoanWorkflowStatus({
        departmentApproval: 'Approved',
        managerApproval: 'Approved',
        hrApproval: 'Pending',
      })
    ).toBe('Pending HR');
    expect(
      deriveLoanWorkflowStatus({
        departmentApproval: 'Approved',
        managerApproval: 'Approved',
        hrApproval: 'Approved',
      })
    ).toBe('Active');
  });

  test('keeps Active after reload-style remapping', () => {
    expect(
      deriveLoanWorkflowStatus({
        departmentApproval: 'Approved',
        managerApproval: 'Approved',
        hrApproval: 'Approved',
        status: 'Active',
      })
    ).toBe('Active');
  });

  test('segregates stage tabs by role', () => {
    const managerTabs = getLoanTabsForRole('manager').map((item) => item.key);
    const hrTabs = getLoanTabsForRole('hr').map((item) => item.key);
    expect(managerTabs).toEqual(['requests', 'department', 'manager']);
    expect(hrTabs).toEqual(['requests', 'hr']);
    expect(canRoleAccessLoanStage('manager', 'hr')).toBe(false);
    expect(canRoleAccessLoanStage('hr', 'department')).toBe(false);
    expect(canRoleAccessLoanStage('admin', 'hr')).toBe(true);
  });

  test('computes salary deduction from percent and fixed amount', () => {
    const employee = { basicPay: 2000, monthlyBonuses: 0, transportAllowance: 0, housingAllowance: 0, foodAllowance: 0 };
    expect(computeLoanSalaryDeduction({ salaryDeductionMode: 'fixed', salaryDeductionValue: 250 }, employee)).toBe(250);
    expect(computeLoanSalaryDeduction({ salaryDeductionMode: 'percent-basic', salaryDeductionValue: 10 }, employee)).toBe(200);
    expect(
      computeLoanSalaryDeduction(
        { salaryDeductionMode: 'percent-gross', salaryDeductionValue: 10, balance: 50 },
        { ...employee, monthlyBonuses: 500 }
      )
    ).toBe(50);
  });
});


describe('loan deduction schedule', () => {
  test('uses the last day of February when the deduction day is 30 or 31', () => {
    expect(deductionDateForMonth(2025, 1, 31)).toBe('2025-02-28');
    expect(deductionDateForMonth(2025, 1, 30)).toBe('2025-02-28');
    expect(deductionDateForMonth(2024, 1, 31)).toBe('2024-02-29');
    const scheduled = normalizeLoanDeductionSchedule({
      amount: 500,
      balance: 500,
      monthlyInstallment: 250,
      tenorMonths: 2,
      issuedOn: '2025-01-15',
      deductionDayOfMonth: 31,
      status: 'Active',
    });
    expect(scheduled.deductionStartDate).toBe('2025-01-15');
    expect(scheduled.deductionDayOfMonth).toBe(31);
    expect(scheduled.deductionEndDate).toBe('2025-02-28');
  });

  test('defaults a blank deduction day to 30 and derives months from balance', () => {
    const scheduled = normalizeLoanDeductionSchedule({
      amount: 900,
      balance: '',
      monthlyInstallment: 300,
      issuedOn: '2025-11-02',
    });
    expect(scheduled.deductionDayOfMonth).toBe(30);
    expect(scheduled.deductionStartDate).toBe('2025-11-02');
    expect(scheduled.deductionEndDate).toBe('2026-01-30');
  });
});
