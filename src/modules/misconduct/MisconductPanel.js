import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { toApiUrl } from '../../config/api';
import { computeMisconductAmount, describeMisconductRule } from './misconductUtils';

const todayIso = () => new Date().toISOString().slice(0, 10);

const emptyDraft = () => ({
  employeeId: '',
  date: todayIso(),
  ruleId: '',
  customAmount: '',
  reason: '',
});

export default function MisconductPanel({
  employees,
  rules,
  currency,
  payrollWorkingDays,
  monthValue,
  jsonAuthHeaders,
  showToast,
  onPayrollChanged,
}) {
  const [open, setOpen] = useState(false);
  const [records, setRecords] = useState([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [draft, setDraft] = useState(emptyDraft);
  const [employeeSearch, setEmployeeSearch] = useState('');
  const ruleList = useMemo(
    () => (Array.isArray(rules) ? rules.filter((rule) => String(rule?.name || '').trim()) : []),
    [rules]
  );
  const employeeList = useMemo(() => (Array.isArray(employees) ? employees : []), [employees]);
  const selectedEmployee = employeeList.find((row) => String(row.id || '') === draft.employeeId) || null;
  const selectedRule = ruleList.find((rule) => rule.id === draft.ruleId) || null;
  const autoAmount = computeMisconductAmount(selectedRule, selectedEmployee, payrollWorkingDays);
  const employeeMatches = useMemo(() => {
    const query = employeeSearch.trim().toLowerCase();
    if (!query || selectedEmployee) {
      return [];
    }
    return employeeList
      .filter(
        (row) =>
          String(row.fullName || '').toLowerCase().includes(query) || String(row.id || '').toLowerCase().includes(query)
      )
      .slice(0, 8);
  }, [employeeList, employeeSearch, selectedEmployee]);

  const loadRecords = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch(toApiUrl('http://localhost:8000/api/modules/misconduct-records'), {
        headers: jsonAuthHeaders || {},
      });
      const data = await response.json().catch(() => ({}));
      if (response.ok) {
        setRecords(Array.isArray(data?.records) ? data.records : []);
      }
    } finally {
      setLoading(false);
    }
  }, [jsonAuthHeaders]);

  useEffect(() => {
    if (open) {
      void loadRecords();
    }
  }, [loadRecords, open]);

  const monthRecords = useMemo(() => {
    const month = String(monthValue || '').slice(0, 7);
    return records
      .filter((row) => !month || String(row.date || '').startsWith(month))
      .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  }, [monthValue, records]);

  const send = async (method, path, body) => {
    const response = await fetch(toApiUrl(`http://localhost:8000/api/modules/misconduct-records${path}`), {
      method,
      headers: jsonAuthHeaders || { 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(data?.error || 'Request failed');
    }
    return data;
  };

  const handleSave = async () => {
    if (!selectedEmployee) {
      showToast('Select the employee first.', 'error');
      return;
    }
    if (!selectedRule) {
      showToast('Select the misconduct type.', 'error');
      return;
    }
    if (!draft.reason.trim()) {
      showToast('Reason / details are required.', 'error');
      return;
    }
    setSaving(true);
    try {
      await send('POST', '', {
        employeeId: selectedEmployee.id,
        employee: selectedEmployee.fullName,
        date: draft.date,
        ruleId: selectedRule.id,
        customAmount: draft.customAmount,
        reason: draft.reason.trim(),
      });
      showToast('Misconduct recorded and payroll updated.', 'success');
      setDraft(emptyDraft());
      setEmployeeSearch('');
      await loadRecords();
      await onPayrollChanged?.();
    } catch (error) {
      showToast(error.message || 'Unable to record misconduct.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleWaive = async (record) => {
    const nextStatus = String(record.status || '') === 'Waived' ? 'Active' : 'Waived';
    try {
      await send('PUT', `/${encodeURIComponent(record.id)}`, { ...record, status: nextStatus });
      showToast(nextStatus === 'Waived' ? 'Misconduct waived.' : 'Misconduct re-applied.', 'success');
      await loadRecords();
      await onPayrollChanged?.();
    } catch (error) {
      showToast(error.message || 'Unable to update misconduct.', 'error');
    }
  };

  const handleDelete = async (record) => {
    if (!window.confirm(`Delete misconduct "${record.ruleName}" for ${record.employee}?`)) {
      return;
    }
    try {
      await send('DELETE', `/${encodeURIComponent(record.id)}`);
      showToast('Misconduct deleted.', 'success');
      await loadRecords();
      await onPayrollChanged?.();
    } catch (error) {
      showToast(error.message || 'Unable to delete misconduct.', 'error');
    }
  };

  return (
    <section className="misconduct-panel">
      <button type="button" className="misconduct-panel-toggle" onClick={() => setOpen((value) => !value)}>
        <span>Misconduct Deductions</span>
        <small>{open ? 'Hide' : 'Record or review misconduct'}</small>
      </button>
      {open ? (
        <div className="misconduct-panel-body">
          {ruleList.length === 0 ? (
            <p className="misconduct-empty">
              No misconduct types are set up yet. Add them in Settings → Misconduct Deductions.
            </p>
          ) : (
            <div className="misconduct-form">
              <label className="misconduct-employee-field">
                <span>Employee *</span>
                <input
                  value={selectedEmployee ? `${selectedEmployee.fullName} (${selectedEmployee.id})` : employeeSearch}
                  placeholder="Search name or ID"
                  onChange={(event) => {
                    setEmployeeSearch(event.target.value);
                    setDraft((prev) => ({ ...prev, employeeId: '' }));
                  }}
                />
                {employeeMatches.length > 0 ? (
                  <div className="misconduct-employee-matches">
                    {employeeMatches.map((row) => (
                      <button
                        type="button"
                        key={row.id}
                        onClick={() => {
                          setDraft((prev) => ({ ...prev, employeeId: String(row.id || '') }));
                          setEmployeeSearch('');
                        }}
                      >
                        {row.fullName} <small>{row.id}</small>
                      </button>
                    ))}
                  </div>
                ) : null}
              </label>
              <label>
                <span>Date *</span>
                <input
                  type="date"
                  value={draft.date}
                  onChange={(event) => setDraft((prev) => ({ ...prev, date: event.target.value }))}
                />
              </label>
              <label>
                <span>Misconduct *</span>
                <select
                  className="filter-select"
                  value={draft.ruleId}
                  onChange={(event) => setDraft((prev) => ({ ...prev, ruleId: event.target.value }))}
                >
                  <option value="">Select misconduct</option>
                  {ruleList.map((rule) => (
                    <option key={rule.id} value={rule.id}>
                      {rule.name} — {describeMisconductRule(rule, currency)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span>Amount ({currency})</span>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={draft.customAmount}
                  placeholder={selectedRule ? autoAmount.toFixed(2) : 'Auto from rule'}
                  onChange={(event) => setDraft((prev) => ({ ...prev, customAmount: event.target.value }))}
                />
              </label>
              <label className="misconduct-reason-field">
                <span>Reason / details *</span>
                <textarea
                  rows="2"
                  value={draft.reason}
                  placeholder="What happened?"
                  onChange={(event) => setDraft((prev) => ({ ...prev, reason: event.target.value }))}
                />
              </label>
              <div className="misconduct-form-actions">
                <span>
                  {selectedRule
                    ? `Deduction: ${currency} ${(Number(draft.customAmount) > 0 ? Number(draft.customAmount) : autoAmount).toFixed(2)}`
                    : 'Leave amount empty to use the rule amount.'}
                </span>
                <button type="button" className="primary-btn" disabled={saving} onClick={handleSave}>
                  {saving ? 'Saving...' : 'Record Misconduct'}
                </button>
              </div>
            </div>
          )}
          <div className="misconduct-records">
            <div className="misconduct-records-head">
              <strong>Records for {monthValue || 'all months'}</strong>
              {loading ? <span>Loading...</span> : <span>{monthRecords.length} record(s)</span>}
            </div>
            {monthRecords.length === 0 && !loading ? (
              <p className="misconduct-empty">No misconduct recorded for this month.</p>
            ) : (
              <div className="misconduct-rules-table-wrap">
                <table className="misconduct-rules-table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Employee</th>
                      <th>Misconduct</th>
                      <th>Reason</th>
                      <th className="payslip-num">Amount</th>
                      <th>Status</th>
                      <th aria-label="Actions" />
                    </tr>
                  </thead>
                  <tbody>
                    {monthRecords.map((record) => (
                      <tr key={record.id} className={record.status === 'Waived' ? 'misconduct-waived' : ''}>
                        <td>{record.date}</td>
                        <td>
                          {record.employee}
                          <small> {record.employeeId}</small>
                        </td>
                        <td>{record.ruleName}</td>
                        <td>{record.reason}</td>
                        <td className="payslip-num">{Number(record.amount || 0).toFixed(2)}</td>
                        <td>{record.status || 'Active'}</td>
                        <td className="misconduct-row-actions">
                          <button type="button" className="mini-btn" onClick={() => handleToggleWaive(record)}>
                            {record.status === 'Waived' ? 'Re-apply' : 'Waive'}
                          </button>
                          <button type="button" className="mini-btn danger" onClick={() => handleDelete(record)}>
                            Delete
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      ) : null}
    </section>
  );
}
