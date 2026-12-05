export const MISCONDUCT_AMOUNT_TYPES = [
  { value: 'fixed', label: 'Fixed amount' },
  { value: 'percent-daily', label: '% of daily wage' },
  { value: 'percent-basic', label: '% of basic pay' },
];

const toNumber = (value) => {
  const numeric = Number(String(value ?? '').replace(/,/g, ''));
  return Number.isFinite(numeric) ? numeric : 0;
};

export const createMisconductRuleId = () => `MR-${Date.now().toString(36).toUpperCase()}`;

export const describeMisconductRule = (rule, currency = '') => {
  const amount = toNumber(rule?.amount);
  if (rule?.amountType === 'percent-daily') {
    return `${amount}% of daily wage`;
  }
  if (rule?.amountType === 'percent-basic') {
    return `${amount}% of basic pay`;
  }
  return `${currency ? `${currency} ` : ''}${amount.toFixed(2)}`;
};

export const computeMisconductAmount = (rule, employee, payrollWorkingDays = 26) => {
  if (!rule) {
    return 0;
  }
  const amount = Math.max(0, toNumber(rule.amount));
  const basicPay = Math.max(0, toNumber(employee?.basicPay));
  const workingDays = Math.max(1, toNumber(employee?.workingDays) || toNumber(payrollWorkingDays) || 26);
  let value = amount;
  if (rule.amountType === 'percent-basic') {
    value = (basicPay * amount) / 100;
  } else if (rule.amountType === 'percent-daily') {
    value = ((basicPay / workingDays) * amount) / 100;
  }
  return Math.round(value * 100) / 100;
};
