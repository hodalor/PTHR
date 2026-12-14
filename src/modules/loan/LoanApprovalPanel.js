import { useState } from 'react';
import { toApiUrl } from '../../config/api';
import { canRoleAccessLoanStage, normalizeLoanStage } from './loanWorkflow';

export default function LoanApprovalPanel({
  selectedLoanDetailRow,
  loanViewTab,
  loanApprovalDrafts,
  setLoanApprovalDrafts,
  loanApprovalSavingId,
  appSettings,
  currentUser,
  getApprovalBadgeClass,
  handleDepartmentLoanDecision,
  handleHrLoanDecision,
  handleManagerLoanDecision,
  jsonAuthHeaders,
  showToast,
  onLoanUpdated,
}) {
  const [deductionMonth, setDeductionMonth] = useState('');
  const [deductionDate, setDeductionDate] = useState('');
  const [deductionAmount, setDeductionAmount] = useState('');
  const [deductionMessage, setDeductionMessage] = useState('');
  const [deductionError, setDeductionError] = useState('');
  const [deductionSaving, setDeductionSaving] = useState(false);
  if (!selectedLoanDetailRow) {
    return null;
  }
  const departmentApproval = normalizeLoanStage(selectedLoanDetailRow.departmentApproval);
  const managerApproval = normalizeLoanStage(selectedLoanDetailRow.managerApproval);
  const hrApproval = normalizeLoanStage(selectedLoanDetailRow.hrApproval);
  const role = String(currentUser?.role || '').trim().toLowerCase();
  const saving = loanApprovalSavingId === selectedLoanDetailRow.id;
  const canDepartmentAct =
    canRoleAccessLoanStage(role, 'department') && departmentApproval === 'Pending';
  const canManagerAct =
    canRoleAccessLoanStage(role, 'manager') &&
    departmentApproval === 'Approved' &&
    managerApproval === 'Pending';
  const canHrAct =
    canRoleAccessLoanStage(role, 'hr') &&
    departmentApproval === 'Approved' &&
    managerApproval === 'Approved' &&
    hrApproval === 'Pending';
  const loanStatus = String(selectedLoanDetailRow.status || '').trim().toLowerCase();
  const canRecordDeduction =
    ['admin', 'tenant-admin', 'hr', 'superadmin'].includes(role) &&
    (loanStatus === 'active' || loanStatus === 'approved');


  const applyDeductionToPayslip = async () => {
    setDeductionMessage('');
    setDeductionError('');
    const month = String(deductionMonth || '').trim();
    if (!/^\d{4}-\d{2}$/.test(month)) {
      setDeductionError('Choose the payslip month (YYYY-MM).');
      return;
    }
    setDeductionSaving(true);
    try {
      const response = await fetch(
        toApiUrl(`http://localhost:8000/api/loans/${encodeURIComponent(selectedLoanDetailRow.id)}/deductions`),
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...(jsonAuthHeaders || {}) },
          body: JSON.stringify({
            month,
            date: deductionDate || undefined,
            amount: deductionAmount === '' ? undefined : Number(deductionAmount),
          }),
        }
      );
      const data = await response.json().catch(() => null);
      if (!response.ok) {
        const message = data?.error || 'Could not apply the loan deduction.';
        setDeductionError(message);
        if (typeof showToast === 'function') {
          showToast(message, 'error');
        }
        return;
      }
      const applied = data?.loan?.deductionHistory?.find((entry) => entry.month === month);
      const message = `Deduction of ${Number(applied?.amount || deductionAmount || 0).toFixed(2)} recorded for ${month}. Payslip net pay was updated.`;
      setDeductionMessage(message);
      if (typeof showToast === 'function') {
        showToast(message, 'success');
      }
      if (typeof onLoanUpdated === 'function' && data?.loan) {
        onLoanUpdated(selectedLoanDetailRow.id, data.loan);
      }
    } catch (error) {
      const message = 'Could not apply the loan deduction.';
      setDeductionError(message);
      if (typeof showToast === 'function') {
        showToast(message, 'error');
      }
    } finally {
      setDeductionSaving(false);
    }
  };

  return (
    <div className="penalty-action-card">
      <strong>Loan Approval Details</strong>
      <span>
        {selectedLoanDetailRow.type || 'Loan'} • {appSettings.defaultCurrency} {selectedLoanDetailRow.amount || '—'} • Issued{' '}
        {selectedLoanDetailRow.issuedOn || '—'}
      </span>
      <span>{selectedLoanDetailRow.purpose || selectedLoanDetailRow.reason || 'No purpose provided.'}</span>
      <div className="details-badges">
        <span className={`approval-stage-badge ${getApprovalBadgeClass(departmentApproval)}`}>
          1. Department: {departmentApproval}
        </span>
        <span className={`approval-stage-badge ${getApprovalBadgeClass(managerApproval)}`}>
          2. Manager: {managerApproval}
        </span>
        <span className={`approval-stage-badge ${getApprovalBadgeClass(hrApproval)}`}>3. HR: {hrApproval}</span>
      </div>
      <p className="settings-help-text">
        Graded flow: Department → Manager → HR. After HR approval the loan becomes Active and can deduct from salary.
      </p>
      <div className="details-grid-table">
        <div className="detail-cell">
          <span>Department Actor</span>
          <strong>{selectedLoanDetailRow.departmentApprover || '—'}</strong>
        </div>
        <div className="detail-cell">
          <span>Department Comment</span>
          <strong>{selectedLoanDetailRow.departmentComment || '—'}</strong>
        </div>
        <div className="detail-cell">
          <span>Manager Actor</span>
          <strong>{selectedLoanDetailRow.managerApprover || '—'}</strong>
        </div>
        <div className="detail-cell">
          <span>Manager Comment</span>
          <strong>{selectedLoanDetailRow.managerComment || '—'}</strong>
        </div>
        <div className="detail-cell">
          <span>HR Actor</span>
          <strong>{selectedLoanDetailRow.hrApprover || '—'}</strong>
        </div>
        <div className="detail-cell">
          <span>HR Comment</span>
          <strong>{selectedLoanDetailRow.hrComment || '—'}</strong>
        </div>
        <div className="detail-cell">
          <span>Salary Deduction</span>
          <strong>
            {selectedLoanDetailRow.salaryDeductionMode === 'percent-basic'
              ? `${selectedLoanDetailRow.salaryDeductionValue || 0}% of basic`
              : selectedLoanDetailRow.salaryDeductionMode === 'percent-gross'
                ? `${selectedLoanDetailRow.salaryDeductionValue || 0}% of gross`
                : `${appSettings.defaultCurrency} ${Number(selectedLoanDetailRow.monthlyInstallment || selectedLoanDetailRow.salaryDeductionValue || 0).toFixed(2)} / month`}
          </strong>
        </div>
        <div className="detail-cell">
          <span>Balance</span>
          <strong>
            {appSettings.defaultCurrency} {Number(selectedLoanDetailRow.balance || selectedLoanDetailRow.amount || 0).toFixed(2)}
          </strong>
        </div>
      </div>
      {loanViewTab !== 'requests' ? (
        <div className="attendance-ops-form">
          <label>
            <span>Actor</span>
            <input
              value={
                (loanApprovalDrafts[selectedLoanDetailRow.id] || {}).actorName ||
                currentUser?.fullName ||
                appSettings.penaltyActorUsername ||
                ''
              }
              onChange={(event) =>
                setLoanApprovalDrafts((prev) => ({
                  ...prev,
                  [selectedLoanDetailRow.id]: {
                    ...(prev[selectedLoanDetailRow.id] || {}),
                    actorName: event.target.value,
                  },
                }))
              }
            />
          </label>
          <label>
            <span>Comment</span>
            <input
              value={(loanApprovalDrafts[selectedLoanDetailRow.id] || {}).comment || ''}
              onChange={(event) =>
                setLoanApprovalDrafts((prev) => ({
                  ...prev,
                  [selectedLoanDetailRow.id]: {
                    ...(prev[selectedLoanDetailRow.id] || {}),
                    comment: event.target.value,
                  },
                }))
              }
            />
          </label>
          <div className="row-actions">
            {loanViewTab === 'department' ? (
              <>
                <button
                  type="button"
                  className="mini-btn"
                  disabled={!canDepartmentAct || saving}
                  onClick={() => handleDepartmentLoanDecision(selectedLoanDetailRow.id, 'Approved')}
                >
                  Approve
                </button>
                <button
                  type="button"
                  className="mini-btn danger"
                  disabled={!canDepartmentAct || saving}
                  onClick={() => handleDepartmentLoanDecision(selectedLoanDetailRow.id, 'Rejected')}
                >
                  Reject
                </button>
              </>
            ) : null}
            {loanViewTab === 'manager' ? (
              <>
                <button
                  type="button"
                  className="mini-btn"
                  disabled={!canManagerAct || saving}
                  onClick={() => handleManagerLoanDecision(selectedLoanDetailRow.id, 'Approved')}
                >
                  Approve
                </button>
                <button
                  type="button"
                  className="mini-btn danger"
                  disabled={!canManagerAct || saving}
                  onClick={() => handleManagerLoanDecision(selectedLoanDetailRow.id, 'Rejected')}
                >
                  Reject
                </button>
              </>
            ) : null}
            {loanViewTab === 'hr' ? (
              <>
                <button
                  type="button"
                  className="mini-btn"
                  disabled={!canHrAct || saving}
                  onClick={() => handleHrLoanDecision(selectedLoanDetailRow.id, 'Approved')}
                >
                  Approve & Activate
                </button>
                <button
                  type="button"
                  className="mini-btn danger"
                  disabled={!canHrAct || saving}
                  onClick={() => handleHrLoanDecision(selectedLoanDetailRow.id, 'Rejected')}
                >
                  Reject
                </button>
              </>
            ) : null}
          </div>
          {loanViewTab === 'department' && !canDepartmentAct ? (
            <p className="settings-help-text">Only Managers (or Admins) can act here while status is Pending.</p>
          ) : null}
          {loanViewTab === 'manager' && !canManagerAct ? (
            <p className="settings-help-text">
              Department must approve first. Only Managers (or Admins) can act while Manager is Pending.
            </p>
          ) : null}
          {loanViewTab === 'hr' && !canHrAct ? (
            <p className="settings-help-text">
              Department and Manager must approve first. Only HR (or Admins) can activate the loan.
            </p>
          ) : null}
        </div>
      ) : null}
      {canRecordDeduction ? (
        <div className="attendance-ops-form">
          <strong>Apply deduction & update payslip</strong>
          <p className="settings-help-text">
            Deducts {selectedLoanDetailRow.deductionStartDate || selectedLoanDetailRow.issuedOn || '—'} through{' '}
            {selectedLoanDetailRow.deductionEndDate || '—'} on day {selectedLoanDetailRow.deductionDayOfMonth || 30}{' '}
            (day 31 uses the last day of shorter months). Use a past month, such as November, to backdate a deduction that was taken outside the system.
          </p>
          <label>
            <span>Month</span>
            <input type="month" value={deductionMonth} onChange={(event) => setDeductionMonth(event.target.value)} />
          </label>
          <label>
            <span>Date</span>
            <input type="date" value={deductionDate} onChange={(event) => setDeductionDate(event.target.value)} />
          </label>
          <label>
            <span>Amount</span>
            <input
              type="number"
              min="0"
              step="0.01"
              placeholder={String(selectedLoanDetailRow.monthlyInstallment || selectedLoanDetailRow.salaryDeductionValue || '')}
              value={deductionAmount}
              onChange={(event) => setDeductionAmount(event.target.value)}
            />
          </label>
          <div className="row-actions">
            <button type="button" className="mini-btn" disabled={deductionSaving} onClick={applyDeductionToPayslip}>
              {deductionSaving ? 'Applying...' : 'Apply deduction & update payslip'}
            </button>
          </div>
          {deductionError ? <p className="form-error">{deductionError}</p> : null}
          {deductionMessage ? <p className="settings-help-text">{deductionMessage}</p> : null}
          {Array.isArray(selectedLoanDetailRow.deductionHistory) && selectedLoanDetailRow.deductionHistory.length > 0 ? (
            <p className="settings-help-text">
              Posted deductions:{' '}
              {selectedLoanDetailRow.deductionHistory
                .map((entry) => `${entry.month} ${Number(entry.amount || 0).toFixed(2)} (${entry.source || 'posted'})`)
                .join(', ')}
            </p>
          ) : (
            <p className="settings-help-text">No deductions posted yet. The balance still shows the full loan.</p>
          )}
        </div>
      ) : null}
    </div>
  );
}
