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
  return normalizeLoanDeductionSchedule({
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
  });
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


const roundLoanMoney = (value) => Math.round(((Number(value) || 0) + Number.EPSILON) * 100) / 100;

const loanIsoDate = (value) => {
  const textValue = String(value || '').trim().slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(textValue) ? textValue : '';
};

export const normalizeDeductionDay = (value) => {
  if (value === undefined || value === null || String(value).trim() === '') {
    return 30;
  }
  const day = Math.round(Number(value));
  if (!Number.isFinite(day)) {
    return 30;
  }
  return Math.max(1, Math.min(31, day));
};

const daysInMonth = (year, monthIndex) => new Date(year, monthIndex + 1, 0).getDate();

export const deductionDateForMonth = (year, monthIndex, deductionDayOfMonth) => {
  const day = Math.min(normalizeDeductionDay(deductionDayOfMonth), daysInMonth(year, monthIndex));
  return `${year}-${String(monthIndex + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
};

const listDeductionHistory = (loan) => {
  if (!Array.isArray(loan?.deductionHistory)) {
    return [];
  }
  return loan.deductionHistory
    .filter((entry) => /^\d{4}-\d{2}$/.test(String(entry?.month || '').slice(0, 7)))
    .map((entry) => ({
      month: String(entry.month).slice(0, 7),
      date: loanIsoDate(entry.date),
      amount: roundLoanMoney(entry.amount),
      payrollId: String(entry.payrollId || ''),
      source: ['auto', 'manual', 'backdate'].includes(entry.source) ? entry.source : 'manual',
    }));
};

const scheduledInstallmentSeed = (loan) => {
  const monthly = Math.max(0, Number(loan?.monthlyInstallment) || 0);
  if (monthly > 0) {
    return monthly;
  }
  const mode = String(loan?.salaryDeductionMode || loan?.deductionMode || 'fixed').trim().toLowerCase();
  const value = Math.max(0, Number(loan?.salaryDeductionValue ?? loan?.deductionValue) || 0);
  if (value > 0 && (mode === 'fixed' || mode === 'amount' || mode === '')) {
    return value;
  }
  return 0;
};

const schedulePrincipal = (loan) => {
  const amount = Math.max(0, Number(loan?.amount) || 0);
  const balanceText = loan?.balance;
  const balance =
    balanceText === undefined || balanceText === null || String(balanceText).trim() === ''
      ? amount
      : Math.max(0, Number(balanceText) || 0);
  const posted = listDeductionHistory(loan).reduce((sum, entry) => roundLoanMoney(sum + entry.amount), 0);
  return roundLoanMoney(balance + posted) || amount;
};

const scheduledInstallmentCount = (loan) => {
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
};

export const normalizeLoanDeductionSchedule = (loan) => {
  const source = loan || {};
  const deductionStartDate = loanIsoDate(source.deductionStartDate) || loanIsoDate(source.issuedOn);
  const deductionDayOfMonth = normalizeDeductionDay(source.deductionDayOfMonth);
  const count = scheduledInstallmentCount(source);
  let deductionEndDate = '';
  const startMatch = deductionStartDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (startMatch && count > 0) {
    const start = new Date(Number(startMatch[1]), Number(startMatch[2]) - 1 + (count - 1), 1);
    deductionEndDate = deductionDateForMonth(start.getFullYear(), start.getMonth(), deductionDayOfMonth);
  }
  const next = {
    ...source,
    deductionStartDate,
    deductionDayOfMonth,
    deductionEndDate,
  };
  if (Array.isArray(source.deductionHistory)) {
    next.deductionHistory = listDeductionHistory(source);
  }
  return next;
};
