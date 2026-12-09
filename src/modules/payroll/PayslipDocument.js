import React, { useMemo } from 'react';

const DEFAULT_CURRENCY_CODE = 'GHS';

const EARNING_LINES = [
  { key: 'basicPay', label: 'Basic Pay', always: true },
  { key: 'monthlyBonuses', label: 'Bonus / Commission' },
  { key: 'transportAllowance', label: 'Transport Allowance' },
  { key: 'housingAllowance', label: 'Housing Allowance' },
  { key: 'foodAllowance', label: 'Food Allowance' },
  { key: 'overtimeEarnings', label: 'Overtime Pay' },
];

const DEDUCTION_LINES = [
  { key: 'napsaDeduction', label: 'Pension Scheme', always: true },
  { key: 'nhimaDeduction', label: 'Health Insurance', always: true },
  { key: 'taxDeduction', label: 'PAYE / Income Tax', always: true },
  { key: 'loanDeduction', label: 'Loan Deduction' },
  { key: 'otherDeduction', label: 'Other Deductions' },
  { key: 'lateDeduction', label: 'Late Deduction' },
  { key: 'noClockInPenalty', label: 'No Clock-In Penalty' },
  { key: 'noClockOutPenalty', label: 'No Clock-Out Penalty' },
  { key: 'absentPenalty', label: 'Absent Days' },
];

const money = (value) => {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : 0;
};

const roundMoney = (value) => Math.round((money(value) + Number.EPSILON) * 100) / 100;

export const formatCurrency = (value, currency = DEFAULT_CURRENCY_CODE) => {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) {
    return '—';
  }
  try {
    return new Intl.NumberFormat('en-GB', {
      style: 'currency',
      currency: String(currency || DEFAULT_CURRENCY_CODE).toUpperCase(),
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(numeric);
  } catch (error) {
    return `${currency || DEFAULT_CURRENCY_CODE} ${numeric.toFixed(2)}`;
  }
};

const parseMisconductBreakdown = (value) => {
  if (Array.isArray(value)) {
    return value;
  }
  if (typeof value === 'string' && value.trim().startsWith('[')) {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed : [];
    } catch (error) {
      return [];
    }
  }
  return [];
};

export const buildEarningsBreakdown = (payrollRow) => {
  const rows = EARNING_LINES.map((line) => {
    const extra =
      line.key === 'overtimeEarnings' && money(payrollRow?.overtimeMinutes) > 0
        ? ` (${Math.round(money(payrollRow.overtimeMinutes) / 60)} hrs)`
        : '';
    return {
      key: line.key,
      label: `${line.label}${extra}`,
      value: roundMoney(payrollRow?.[line.key]),
      always: Boolean(line.always),
    };
  });
  const total = roundMoney(rows.reduce((sum, row) => sum + row.value, 0));
  const storedGross = roundMoney(payrollRow?.totalEarnings || payrollRow?.grossPay);
  return {
    rows,
    total: storedGross > 0 ? storedGross : total,
  };
};

export const buildDeductionsBreakdown = (payrollRow) => {
  const rows = DEDUCTION_LINES.map((line) => {
    let label = line.label;
    if (line.key === 'lateDeduction' && money(payrollRow?.lateMinutes) > 0) {
      label = `${label} (${Math.round(money(payrollRow.lateMinutes))} min)`;
    }
    if (line.key === 'absentPenalty' && money(payrollRow?.absentDays) > 0) {
      label = `${label} (${Math.round(money(payrollRow.absentDays))})`;
    }
    return {
      key: line.key,
      label,
      value: roundMoney(payrollRow?.[line.key]),
      always: Boolean(line.always),
    };
  });
  const attendanceParts =
    money(payrollRow?.lateDeduction) +
    money(payrollRow?.noClockInPenalty) +
    money(payrollRow?.noClockOutPenalty) +
    money(payrollRow?.absentPenalty);
  const attendanceTotal = roundMoney(payrollRow?.totalAttendancePenalty);
  if (attendanceTotal > attendanceParts + 0.009) {
    rows.push({
      key: 'otherAttendancePenalty',
      label: 'Other Attendance Penalties',
      value: roundMoney(attendanceTotal - attendanceParts),
    });
  }
  const misconductLines = parseMisconductBreakdown(payrollRow?.misconductBreakdown);
  const misconductTotal = roundMoney(payrollRow?.misconductDeduction);
  if (misconductLines.length > 0) {
    misconductLines.forEach((line) => {
      const label = String(line?.label || line?.name || 'Misconduct').trim() || 'Misconduct';
      const count = Math.round(money(line?.count));
      rows.push({
        key: `misconduct:${label.toLowerCase()}`,
        label: count > 1 ? `${label} (×${count})` : label,
        value: roundMoney(line?.amount),
      });
    });
  } else if (misconductTotal > 0) {
    rows.push({ key: 'misconductDeduction', label: 'Misconduct Deductions', value: misconductTotal });
  }
  const loanLines = parseMisconductBreakdown(payrollRow?.loanBreakdown);
  if (loanLines.length > 0) {
    const loanRow = rows.find((row) => row.key === 'loanDeduction');
    if (loanRow) {
      loanRow.label =
        loanLines.length === 1
          ? `Loan Deduction (${loanLines[0].label || 'Loan'})`
          : `Loan Deduction (${loanLines.length} loans)`;
    }
  }
  const partsSum = roundMoney(rows.reduce((sum, row) => sum + row.value, 0));
  const storedTotal = roundMoney(payrollRow?.totalDeductions);
  if (storedTotal > partsSum + 0.009) {
    const otherRow = rows.find((row) => row.key === 'otherDeduction');
    otherRow.value = roundMoney(otherRow.value + (storedTotal - partsSum));
  }
  const total = roundMoney(rows.reduce((sum, row) => sum + row.value, 0));
  return { rows, total };
};

const employeeMonthKey = (row) => String(row?.employeeId || row?.employee || '').trim().toLowerCase();

const computePayrollYtd = ({ payrollRow, allPayrollRows = [] }) => {
  const employeeKey = employeeMonthKey(payrollRow);
  const currentMonth = String(payrollRow?.month || '').slice(0, 7);
  const sourceRows = employeeKey
    ? (Array.isArray(allPayrollRows) ? allPayrollRows : []).filter((row) => {
        if (employeeMonthKey(row) !== employeeKey) {
          return false;
        }
        const rowMonth = String(row?.month || '').slice(0, 7);
        return !(currentMonth && rowMonth && rowMonth > currentMonth);
      })
    : [];
  const rows = sourceRows.length > 0 ? sourceRows : [payrollRow];
  return rows.reduce(
    (acc, row) => {
      const earnings = buildEarningsBreakdown(row);
      const deductions = buildDeductionsBreakdown(row);
      earnings.rows.forEach((line) => {
        acc.earnings[line.key] = roundMoney((acc.earnings[line.key] || 0) + line.value);
      });
      deductions.rows.forEach((line) => {
        acc.deductions[line.key] = roundMoney((acc.deductions[line.key] || 0) + line.value);
      });
      acc.grossPay = roundMoney(acc.grossPay + earnings.total);
      acc.totalDeductions = roundMoney(acc.totalDeductions + deductions.total);
      acc.netPay = roundMoney(acc.netPay + money(row?.netPayable));
      return acc;
    },
    { grossPay: 0, totalDeductions: 0, netPay: 0, earnings: {}, deductions: {} }
  );
};

const visibleLines = (rows, ytdValues) =>
  rows.filter((row) => row.always || row.value > 0 || money(ytdValues[row.key]) > 0);

const initialsOf = (name) =>
  String(name || '')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join('') || 'HR';

function LineTable({ title, rows, ytdValues, totalLabel, total, ytdTotal, currencyCode }) {
  return (
    <table className="payslip-table">
      <thead>
        <tr>
          <th>{title}</th>
          <th className="payslip-num">Current</th>
          <th className="payslip-num">YTD</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.key}>
            <td>{row.label}</td>
            <td className="payslip-num">{formatCurrency(row.value, currencyCode)}</td>
            <td className="payslip-num payslip-muted">{formatCurrency(ytdValues[row.key] || 0, currencyCode)}</td>
          </tr>
        ))}
        <tr className="payslip-total-row">
          <td>{totalLabel}</td>
          <td className="payslip-num">{formatCurrency(total, currencyCode)}</td>
          <td className="payslip-num">{formatCurrency(ytdTotal, currencyCode)}</td>
        </tr>
      </tbody>
    </table>
  );
}

export function PayslipDocument({ company, employee, payroll, payrollRow, allPayrollRows, currency, documentRef }) {
  const currencyCode = String(currency || company?.defaultCurrency || DEFAULT_CURRENCY_CODE).toUpperCase();
  const primaryColor = String(company?.primaryColor || '#0f4ca3');
  const secondaryColor = String(company?.secondaryColor || '#21aa9c');
  const companyName = String(company?.companyName || 'PTHR');
  const logoUrl = String(company?.logoUrl || '').trim();
  const earnings = useMemo(() => buildEarningsBreakdown(payrollRow), [payrollRow]);
  const deductions = useMemo(() => buildDeductionsBreakdown(payrollRow), [payrollRow]);
  const ytd = useMemo(
    () => computePayrollYtd({ payrollRow, allPayrollRows: Array.isArray(allPayrollRows) ? allPayrollRows : [] }),
    [payrollRow, allPayrollRows]
  );
  const netPay = roundMoney(money(payrollRow?.netPayable) || earnings.total - deductions.total);
  const earningRows = visibleLines(earnings.rows, ytd.earnings);
  const deductionRows = visibleLines(deductions.rows, ytd.deductions);
  const contactLines = [
    company?.companyAddress,
    [company?.companyPhone ? `Tel: ${company.companyPhone}` : '', company?.companyEmail || ''].filter(Boolean).join('  |  '),
    company?.companyWebsite,
  ].filter((line) => String(line || '').trim());
  const accountLabel = payrollRow?.bankAccountNumber
    ? `${payrollRow.bankName || 'Bank'} • ${payrollRow.bankAccountNumber}`
    : payrollRow?.mobileMoneyNumber
      ? `${payrollRow.mobileMoneyNetwork || 'Mobile Money'} • ${payrollRow.mobileMoneyNumber}`
      : '';
  const detailItems = [
    ['Employee Name', employee?.fullName || payrollRow?.employee],
    ['Employee ID', employee?.employeeId || payrollRow?.employeeId],
    ['Position', employee?.position],
    ['Department', employee?.department],
    ['Pay Type', payroll?.payType || 'Monthly'],
    ['Working Days', payroll?.workingDays || payrollRow?.workingDays],
    ['Days Absent', money(payrollRow?.absentDays) > 0 ? Math.round(money(payrollRow.absentDays)) : ''],
    ['Tax ID (PAYE)', employee?.taxId || payrollRow?.taxId],
    ['Pension No.', employee?.pensionId || payrollRow?.pensionId],
    ['Health Insurance No.', employee?.nhimaNumber || payrollRow?.nhimaNumber],
    ['Payment Method', payroll?.paymentMethod || 'Bank Transfer'],
    ['Account', accountLabel],
  ].filter(([, value]) => value !== undefined && value !== null && String(value).trim() !== '' && String(value) !== '—');
  const signatoryName = String(company?.payslipSignatoryName || '').trim();
  const signatoryTitle = String(company?.payslipSignatoryTitle || '').trim() || 'HR / Payroll';
  const footerNote =
    String(company?.payslipFooterNote || '').trim() ||
    'This is a computer-generated payslip. Please contact HR / Payroll with any questions about this payslip.';

  return (
    <div
      className="payslip-document"
      data-payslip-layout="letterhead-v2"
      ref={documentRef}
      style={{ '--payslip-primary': primaryColor, '--payslip-secondary': secondaryColor }}
    >
      <header className="payslip-letterhead">
        <div className="payslip-brand">
          {logoUrl ? (
            <img className="payslip-logo" src={logoUrl} alt={`${companyName} logo`} />
          ) : (
            <div className="payslip-logo payslip-logo-fallback">{initialsOf(companyName)}</div>
          )}
          <div>
            <div className="payslip-company-name">{companyName}</div>
            {company?.companyTagline ? <div className="payslip-company-tagline">{company.companyTagline}</div> : null}
            {company?.companyRegistrationNumber ? (
              <div className="payslip-company-reg">Reg. No: {company.companyRegistrationNumber}</div>
            ) : null}
          </div>
        </div>
        {contactLines.length > 0 ? (
          <div className="payslip-company-contact">
            {contactLines.map((line) => (
              <span key={line}>{line}</span>
            ))}
          </div>
        ) : null}
      </header>
      <div className="payslip-rule" />

      <section className="payslip-title-row">
        <h1>PAYSLIP</h1>
        <dl>
          <div>
            <dt>Period</dt>
            <dd>{payroll?.period || payrollRow?.month || '—'}</dd>
          </div>
          <div>
            <dt>Payroll #</dt>
            <dd>{payroll?.payrollId || payrollRow?.id || '—'}</dd>
          </div>
          <div>
            <dt>Status</dt>
            <dd>{payroll?.status || payrollRow?.status || '—'}</dd>
          </div>
        </dl>
      </section>

      <section className="payslip-details">
        {detailItems.map(([label, value]) => (
          <div key={label}>
            <span>{label}</span>
            <strong>{value}</strong>
          </div>
        ))}
      </section>

      <section className="payslip-tables">
        <LineTable
          title="Earnings"
          rows={earningRows}
          ytdValues={ytd.earnings}
          totalLabel="Gross Pay"
          total={earnings.total}
          ytdTotal={ytd.grossPay}
          currencyCode={currencyCode}
        />
        <LineTable
          title="Deductions"
          rows={deductionRows}
          ytdValues={ytd.deductions}
          totalLabel="Total Deductions"
          total={deductions.total}
          ytdTotal={ytd.totalDeductions}
          currencyCode={currencyCode}
        />
      </section>

      <section className="payslip-summary">
        <div>
          <span>Gross Pay</span>
          <strong>{formatCurrency(earnings.total, currencyCode)}</strong>
        </div>
        <div>
          <span>Total Deductions</span>
          <strong>{formatCurrency(deductions.total, currencyCode)}</strong>
        </div>
        <div className="payslip-summary-net">
          <span>Net Pay</span>
          <strong>{formatCurrency(netPay, currencyCode)}</strong>
          <small>YTD {formatCurrency(ytd.netPay, currencyCode)}</small>
        </div>
      </section>

      <section className="payslip-signatures">
        <div>
          <div className="payslip-signature-line" />
          <strong>{signatoryName || ' '}</strong>
          <span>{signatoryTitle}</span>
        </div>
        <div>
          <div className="payslip-signature-line" />
          <strong>{employee?.fullName || payrollRow?.employee || ' '}</strong>
          <span>Employee</span>
        </div>
      </section>

      <footer className="payslip-footer">
        <p>{footerNote}</p>
        <p>
          {companyName}
          {company?.companyEmail ? ` • ${company.companyEmail}` : ''}
          {company?.companyPhone ? ` • ${company.companyPhone}` : ''}
        </p>
      </footer>
    </div>
  );
}

export default PayslipDocument;
