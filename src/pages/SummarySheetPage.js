import { useEffect, useMemo, useState } from 'react';
import { toApiUrl } from '../config/api';

const DEFAULT_EXPORT_FIELDS = [
  { key: 'employeeId', label: 'Employee ID', defaultOn: true },
  { key: 'employee', label: 'Employee Name', defaultOn: true },
  { key: 'department', label: 'Department', defaultOn: true },
  { key: 'position', label: 'Position', defaultOn: false },
  { key: 'month', label: 'Month', defaultOn: true },
  { key: 'basicPay', label: 'Basic Pay', defaultOn: true },
  { key: 'monthlyBonuses', label: 'Bonuses', defaultOn: true },
  { key: 'transportAllowance', label: 'Transport', defaultOn: true },
  { key: 'housingAllowance', label: 'Housing', defaultOn: true },
  { key: 'foodAllowance', label: 'Food', defaultOn: false },
  { key: 'overtimeEarnings', label: 'Overtime', defaultOn: true },
  { key: 'totalEarnings', label: 'Total Earnings', defaultOn: true },
  { key: 'napsaDeduction', label: 'Pension', defaultOn: true },
  { key: 'nhimaDeduction', label: 'Health Insurance', defaultOn: true },
  { key: 'taxDeduction', label: 'PAYE / Tax', defaultOn: true },
  { key: 'loanDeduction', label: 'Loan Deduction', defaultOn: true },
  { key: 'lateDeduction', label: 'Late Deduction', defaultOn: true },
  { key: 'noClockInPenalty', label: 'No Clock-In', defaultOn: false },
  { key: 'noClockOutPenalty', label: 'No Clock-Out', defaultOn: false },
  { key: 'absentPenalty', label: 'Absent Penalty', defaultOn: true },
  { key: 'misconductDeduction', label: 'Misconduct', defaultOn: true },
  { key: 'otherDeduction', label: 'Other Deductions', defaultOn: true },
  { key: 'totalDeductions', label: 'Total Deductions', defaultOn: true },
  { key: 'netPayable', label: 'Net Pay', defaultOn: true },
  { key: 'status', label: 'Payroll Status', defaultOn: false },
];

const money = (value) => {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : 0;
};

const formatMoney = (value, currency) => {
  const numeric = money(value);
  try {
    return new Intl.NumberFormat('en-GB', {
      style: 'currency',
      currency: String(currency || 'GHS').toUpperCase(),
      minimumFractionDigits: 2,
    }).format(numeric);
  } catch (error) {
    return `${currency || ''} ${numeric.toFixed(2)}`.trim();
  }
};

export default function SummarySheetPage({
  authHeaders,
  jsonAuthHeaders,
  appSettings,
  downloadCsv,
  downloadPdf,
  showToast,
}) {
  const currency = appSettings?.defaultCurrency || 'GHS';
  const now = new Date();
  const defaultMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const [monthFrom, setMonthFrom] = useState(defaultMonth);
  const [monthTo, setMonthTo] = useState(defaultMonth);
  const [department, setDepartment] = useState('All');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [rows, setRows] = useState([]);
  const [departments, setDepartments] = useState(['All']);
  const [summary, setSummary] = useState({
    employeeCount: 0,
    totalEarnings: 0,
    totalDeductions: 0,
    totalNet: 0,
    totalLoans: 0,
  });
  const [exportOpen, setExportOpen] = useState(false);
  const [exportFormat, setExportFormat] = useState('csv');
  const [selectedFields, setSelectedFields] = useState(() =>
    Object.fromEntries(DEFAULT_EXPORT_FIELDS.map((field) => [field.key, field.defaultOn]))
  );

  const loadSummary = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        monthFrom,
        monthTo,
        department,
        search,
      });
      const response = await fetch(toApiUrl(`http://localhost:8000/api/summary-sheet?${params}`), {
        headers: authHeaders || {},
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data?.error || 'Failed to load summary sheet');
      }
      setRows(Array.isArray(data.rows) ? data.rows : []);
      setDepartments(['All', ...(Array.isArray(data.departments) ? data.departments : [])]);
      setSummary(
        data.summary || {
          employeeCount: 0,
          totalEarnings: 0,
          totalDeductions: 0,
          totalNet: 0,
          totalLoans: 0,
        }
      );
    } catch (error) {
      showToast?.(error.message || 'Unable to load summary sheet', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadSummary();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [monthFrom, monthTo, department]);

  const filteredRows = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) {
      return rows;
    }
    return rows.filter(
      (row) =>
        String(row.employee || '').toLowerCase().includes(query) ||
        String(row.employeeId || '').toLowerCase().includes(query) ||
        String(row.department || '').toLowerCase().includes(query)
    );
  }, [rows, search]);

  const exportHeaders = DEFAULT_EXPORT_FIELDS.filter((field) => selectedFields[field.key]);

  const downloadCsvLocal = (fileName, headers, exportRows) => {
    const escape = (value) => `"${String(value ?? '').replace(/"/g, '""')}"`;
    const lines = [headers.map((header) => escape(header.label)).join(',')];
    exportRows.forEach((row) => {
      lines.push(headers.map((header) => escape(row[header.key])).join(','));
    });
    const blob = new Blob([`\uFEFF${lines.join('\n')}`], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName || 'summary-sheet.csv';
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    return true;
  };

  const downloadPdfLocal = (title, headers, exportRows) => {
    const safeCell = (value) =>
      String(value ?? '')
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;');
    const tableHead = headers.map((header) => `<th>${safeCell(header.label)}</th>`).join('');
    const tableRows = exportRows
      .map((row) => `<tr>${headers.map((header) => `<td>${safeCell(row[header.key])}</td>`).join('')}</tr>`)
      .join('');
    const printWindow = window.open('', '_blank', 'noopener,noreferrer');
    if (!printWindow) {
      return false;
    }
    printWindow.document.write(
      `<html><head><title>${safeCell(title)}</title><style>
        @page{size:A4 landscape;margin:10mm}
        body{font-family:Segoe UI,Arial,sans-serif;padding:12px;color:#1b2533}
        h2{margin:0 0 12px;font-size:16px}
        table{border-collapse:collapse;width:100%;min-width:720px}
        th,td{border:1px solid #d5dff2;padding:6px 8px;font-size:11px;text-align:left;white-space:nowrap}
        th{background:#eef4ff;font-weight:700}
      </style></head><body><h2>${safeCell(
        title
      )}</h2><table><thead><tr>${tableHead}</tr></thead><tbody>${tableRows}</tbody></table></body></html>`
    );
    printWindow.document.close();
    printWindow.focus();
    window.setTimeout(() => {
      try {
        printWindow.print();
      } catch (error) {
        // ignore
      }
    }, 250);
    return true;
  };

  const handleExport = () => {
    if (!exportHeaders.length) {
      showToast?.('Select at least one field to export.', 'error');
      return;
    }
    if (!filteredRows.length) {
      showToast?.('No rows to export for the current filters.', 'error');
      return;
    }
    const headers = exportHeaders.map((field) => ({ key: field.key, label: field.label }));
    const exportRows = filteredRows.map((row) => {
      const next = {};
      exportHeaders.forEach((field) => {
        next[field.key] = row[field.key] ?? '';
      });
      return next;
    });
    const title = `Payroll Summary ${monthFrom} to ${monthTo}`;
    let ok = false;
    if (exportFormat === 'pdf') {
      ok = downloadPdf?.(title, headers, exportRows);
      if (!ok) {
        ok = downloadPdfLocal(title, headers, exportRows);
      }
    } else {
      ok = downloadCsv?.(`summary-sheet-${monthFrom}-${monthTo}.csv`, headers, exportRows);
      if (!ok) {
        ok = downloadCsvLocal(`summary-sheet-${monthFrom}-${monthTo}.csv`, headers, exportRows);
      }
    }
    if (!ok) {
      showToast?.('Export was blocked by the browser. Allow pop-ups for this site and try again.', 'error');
      return;
    }
    setExportOpen(false);
    showToast?.(`Exported ${exportRows.length} row(s) as ${exportFormat.toUpperCase()}.`, 'success');
  };

  return (
    <section className="panel">
      <div className="panel-title-row">
        <div>
          <h2>Summary Sheet</h2>
          <p>Company-wide earnings and deductions for the selected month range</p>
        </div>
        <div className="panel-title-actions">
          <button type="button" className="neutral-btn" onClick={() => void loadSummary()} disabled={loading}>
            {loading ? 'Refreshing...' : 'Refresh'}
          </button>
          <button
            type="button"
            className="primary-btn"
            onClick={() => {
              if (!filteredRows.length) {
                showToast?.('No rows to export for the current filters.', 'error');
                return;
              }
              setExportOpen(true);
            }}
          >
            Export
          </button>
        </div>
      </div>

      <div className="attendance-audit-filters">
        <label>
          <span>From Month</span>
          <input type="month" value={monthFrom} onChange={(event) => setMonthFrom(event.target.value)} />
        </label>
        <label>
          <span>To Month</span>
          <input type="month" value={monthTo} onChange={(event) => setMonthTo(event.target.value)} />
        </label>
        <label>
          <span>Department</span>
          <select className="filter-select" value={department} onChange={(event) => setDepartment(event.target.value)}>
            {departments.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>Search</span>
          <input
            value={search}
            placeholder="Name, ID, department"
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>
      </div>

      <div className="attendance-stats-grid">
        <article className="attendance-stat">
          <strong>{summary.employeeCount || filteredRows.length}</strong>
          <span>Employees</span>
        </article>
        <article className="attendance-stat">
          <strong>{formatMoney(summary.totalEarnings, currency)}</strong>
          <span>Total Earnings</span>
        </article>
        <article className="attendance-stat">
          <strong>{formatMoney(summary.totalDeductions, currency)}</strong>
          <span>Total Deductions</span>
        </article>
        <article className="attendance-stat">
          <strong>{formatMoney(summary.totalLoans, currency)}</strong>
          <span>Loan Deductions</span>
        </article>
        <article className="attendance-stat">
          <strong>{formatMoney(summary.totalNet, currency)}</strong>
          <span>Net Pay</span>
        </article>
      </div>

      <div className="summary-sheet-table-wrap">
        <table className="summary-sheet-table">
          <thead>
            <tr>
              <th>Employee</th>
              <th>ID</th>
              <th>Department</th>
              <th>Month</th>
              <th className="payslip-num">Basic</th>
              <th className="payslip-num">Bonuses</th>
              <th className="payslip-num">Allowances</th>
              <th className="payslip-num">Overtime</th>
              <th className="payslip-num">Total Earnings</th>
              <th className="payslip-num">Pension</th>
              <th className="payslip-num">Health</th>
              <th className="payslip-num">Tax</th>
              <th className="payslip-num">Loan</th>
              <th className="payslip-num">Late</th>
              <th className="payslip-num">Absent</th>
              <th className="payslip-num">Misconduct</th>
              <th className="payslip-num">Other</th>
              <th className="payslip-num">Total Deductions</th>
              <th className="payslip-num">Net Pay</th>
            </tr>
          </thead>
          <tbody>
            {filteredRows.length === 0 ? (
              <tr>
                <td colSpan={19}>{loading ? 'Loading summary...' : 'No payroll rows for this filter.'}</td>
              </tr>
            ) : (
              filteredRows.map((row) => {
                const allowances =
                  money(row.transportAllowance) + money(row.housingAllowance) + money(row.foodAllowance);
                return (
                  <tr key={`${row.employeeId}-${row.month}-${row.id || ''}`}>
                    <td>{row.employee}</td>
                    <td>{row.employeeId}</td>
                    <td>{row.department || '—'}</td>
                    <td>{row.month}</td>
                    <td className="payslip-num">{formatMoney(row.basicPay, currency)}</td>
                    <td className="payslip-num">{formatMoney(row.monthlyBonuses, currency)}</td>
                    <td className="payslip-num">{formatMoney(allowances, currency)}</td>
                    <td className="payslip-num">{formatMoney(row.overtimeEarnings, currency)}</td>
                    <td className="payslip-num">
                      <strong>{formatMoney(row.totalEarnings, currency)}</strong>
                    </td>
                    <td className="payslip-num">{formatMoney(row.napsaDeduction, currency)}</td>
                    <td className="payslip-num">{formatMoney(row.nhimaDeduction, currency)}</td>
                    <td className="payslip-num">{formatMoney(row.taxDeduction, currency)}</td>
                    <td className="payslip-num">{formatMoney(row.loanDeduction, currency)}</td>
                    <td className="payslip-num">{formatMoney(row.lateDeduction, currency)}</td>
                    <td className="payslip-num">{formatMoney(row.absentPenalty, currency)}</td>
                    <td className="payslip-num">{formatMoney(row.misconductDeduction, currency)}</td>
                    <td className="payslip-num">{formatMoney(row.otherDeduction, currency)}</td>
                    <td className="payslip-num">
                      <strong>{formatMoney(row.totalDeductions, currency)}</strong>
                    </td>
                    <td className="payslip-num">
                      <strong>{formatMoney(row.netPayable, currency)}</strong>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {exportOpen ? (
        <div className="modal-backdrop" onClick={() => setExportOpen(false)}>
          <div className="modal-card" onClick={(event) => event.stopPropagation()} style={{ maxWidth: 640 }}>
            <div className="panel-title-row">
              <div>
                <h3>Export Summary Sheet</h3>
                <p>Choose fields to include in the export</p>
              </div>
              <button type="button" className="mini-btn danger" onClick={() => setExportOpen(false)}>
                Close
              </button>
            </div>
            <div className="attendance-ops-form" style={{ marginBottom: 12 }}>
              <label>
                <span>Format</span>
                <select className="filter-select" value={exportFormat} onChange={(event) => setExportFormat(event.target.value)}>
                  <option value="csv">CSV</option>
                  <option value="pdf">PDF</option>
                </select>
              </label>
            </div>
            <div className="multi-select-checklist">
              {DEFAULT_EXPORT_FIELDS.map((field) => (
                <label key={field.key} className={`multi-select-option ${selectedFields[field.key] ? 'selected' : ''}`}>
                  <input
                    type="checkbox"
                    checked={Boolean(selectedFields[field.key])}
                    onChange={(event) =>
                      setSelectedFields((prev) => ({
                        ...prev,
                        [field.key]: event.target.checked,
                      }))
                    }
                  />
                  <span>{field.label}</span>
                </label>
              ))}
            </div>
            <div className="row-actions" style={{ marginTop: 14, justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="neutral-btn"
                onClick={() =>
                  setSelectedFields(Object.fromEntries(DEFAULT_EXPORT_FIELDS.map((field) => [field.key, true])))
                }
              >
                Select all
              </button>
              <button type="button" className="primary-btn" onClick={handleExport}>
                Export {exportFormat.toUpperCase()}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
