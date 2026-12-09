import {
  canRoleAccessLoanStage,
  computeLoanSalaryDeduction,
  deriveLoanWorkflowStatus,
  getLoanTabsForRole,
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
