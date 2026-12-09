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
}) {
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
    </div>
  );
}
