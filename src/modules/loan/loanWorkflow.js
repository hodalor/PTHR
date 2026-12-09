export const LOAN_APPROVAL_ORDER = ['department', 'manager', 'hr'];

export const LOAN_STAGE_ROLES = {
  department: new Set(['manager', 'admin', 'tenant-admin', 'superadmin']),
  manager: new Set(['manager', 'admin', 'tenant-admin', 'superadmin']),
  hr: new Set(['hr', 'admin', 'tenant-admin', 'superadmin']),
};

export const normalizeLoanStage = (value, fallback = 'Pending') => {
  const normalized = String(value || '').trim();
  if (!normalized) {
    return fallback;
  }
  const lower = normalized.toLowerCase();
  if (lower === 'approved') {
    return 'Approved';
  }
  if (lower === 'rejected') {
    return 'Rejected';
  }
  if (lower === 'pending') {
    return 'Pending';
  }
  return normalized;
};

export const deriveLoanWorkflowStatus = ({
  departmentApproval,
  managerApproval,
  hrApproval,
  status,
}) => {
  const department = normalizeLoanStage(departmentApproval);
  const manager = normalizeLoanStage(managerApproval);
  const hr = normalizeLoanStage(hrApproval);
  const statusLower = String(status || '').trim().toLowerCase();
  if (statusLower === 'closed') {
    return 'Closed';
  }
  if (statusLower === 'active') {
    return 'Active';
  }
  if (department === 'Rejected' || manager === 'Rejected' || hr === 'Rejected' || statusLower === 'rejected') {
    return 'Rejected';
  }
  if (department !== 'Approved') {
    return 'Pending Department';
  }
  if (manager !== 'Approved') {
    return 'Pending Manager';
  }
  if (hr !== 'Approved') {
    return 'Pending HR';
  }
  return 'Active';
};

export const normalizeLoanApprovalRecord = (record) => {
  const source = record || {};
  const statusLower = String(source.status || '').trim().toLowerCase();
  const inferredComplete =
    statusLower === 'approved' || statusLower === 'active' || statusLower === 'closed';
  const inferredRejected = statusLower === 'rejected';
  const fallbackStage = inferredComplete ? 'Approved' : inferredRejected ? 'Rejected' : 'Pending';
  const departmentApproval = normalizeLoanStage(source.departmentApproval || source.supervisorApproval, fallbackStage);
  const managerApproval = normalizeLoanStage(
    source.managerApproval || source.finalManagerApproval || source.branchManagerApproval,
    fallbackStage
  );
  const hrApproval = normalizeLoanStage(source.hrApproval, fallbackStage);
  return {
    ...source,
    departmentApproval,
    managerApproval,
    hrApproval,
    status: deriveLoanWorkflowStatus({
      departmentApproval,
      managerApproval,
      hrApproval,
      status: source.status,
    }),
  };
};

export const canRoleAccessLoanStage = (role, stage) => {
  const normalizedRole = String(role || '').trim().toLowerCase();
  if (!normalizedRole || normalizedRole === 'employee') {
    return false;
  }
  if (normalizedRole === 'admin' || normalizedRole === 'tenant-admin' || normalizedRole === 'superadmin') {
    return true;
  }
  return LOAN_STAGE_ROLES[stage]?.has(normalizedRole) || false;
};

export const getLoanTabsForRole = (role) => {
  const items = [
    { key: 'requests', label: 'Loan Requests' },
    { key: 'department', label: 'Department Approval' },
    { key: 'manager', label: 'Manager Approval' },
    { key: 'hr', label: 'HR Approval' },
  ];
  const normalizedRole = String(role || '').trim().toLowerCase();
  if (!normalizedRole || normalizedRole === 'employee') {
    return items.filter((item) => item.key === 'requests');
  }
  return items.filter((item) => item.key === 'requests' || canRoleAccessLoanStage(normalizedRole, item.key));
};

export const isLoanCountableStatus = (status) => {
  const normalized = String(status || '').trim().toLowerCase();
  return normalized === 'active' || normalized === 'approved';
};

export const computeLoanSalaryDeduction = (loan, employee = {}, options = {}) => {
  const mode = String(loan?.salaryDeductionMode || loan?.deductionMode || 'fixed').trim().toLowerCase();
  const value = Math.max(0, Number(loan?.salaryDeductionValue ?? loan?.deductionValue ?? loan?.monthlyInstallment) || 0);
  const basicPay = Math.max(0, Number(employee?.basicPay) || 0);
  const grossPay = Math.max(
    0,
    Number(options.grossPay) ||
      basicPay +
        Number(employee?.monthlyBonuses || 0) +
        Number(employee?.transportAllowance || 0) +
        Number(employee?.housingAllowance || 0) +
        Number(employee?.foodAllowance || 0)
  );
  let amount = value;
  if (mode === 'percent-basic' || mode === 'percent_of_basic' || mode === '%-basic') {
    amount = (basicPay * value) / 100;
  } else if (mode === 'percent-gross' || mode === 'percent_of_gross' || mode === '%-gross') {
    amount = (grossPay * value) / 100;
  } else if (mode === 'percent' && value > 0 && value <= 100) {
    amount = (basicPay * value) / 100;
  }
  const installment = Math.max(0, Number(loan?.monthlyInstallment) || 0);
  if (!(amount > 0) && installment > 0) {
    amount = installment;
  }
  const balance = Math.max(0, Number(loan?.balance ?? loan?.amount) || 0);
  if (balance > 0) {
    amount = Math.min(amount, balance);
  }
  return Math.round(amount * 100) / 100;
};

export const describeLoanDeduction = (loan, currency = '') => {
  const mode = String(loan?.salaryDeductionMode || 'fixed').trim().toLowerCase();
  const value = Math.max(0, Number(loan?.salaryDeductionValue ?? loan?.monthlyInstallment) || 0);
  const prefix = currency ? `${currency} ` : '';
  if (mode === 'percent-basic') {
    return `${value}% of basic pay`;
  }
  if (mode === 'percent-gross') {
    return `${value}% of gross pay`;
  }
  return `${prefix}${value.toFixed(2)} / month`;
};
