const normalizeStage = (value) => {
  const normalized = String(value || '').trim();
  if (!normalized) {
    return 'Pending';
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

export default function LoanApprovalPanel({
  selectedLoanDetailRow,
  loanViewTab,
  loanApprovalDrafts,
  setLoanApprovalDrafts,
  loanApprovalSavingId,
  appSettings,
  getApprovalBadgeClass,
  handleDepartmentLoanDecision,
  handleHrLoanDecision,
  handleManagerLoanDecision,
}) {
  if (!selectedLoanDetailRow) {
    return null;
  }
  const departmentApproval = normalizeStage(selectedLoanDetailRow.departmentApproval);
  const hrApproval = normalizeStage(selectedLoanDetailRow.hrApproval);
  const managerApproval = normalizeStage(selectedLoanDetailRow.managerApproval);
  const saving = loanApprovalSavingId === selectedLoanDetailRow.id;
  const canDepartmentAct = departmentApproval === 'Pending';
  const canHrAct = departmentApproval === 'Approved' && hrApproval === 'Pending';
  const canManagerAct =
    departmentApproval === 'Approved' && hrApproval === 'Approved' && managerApproval === 'Pending';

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
          Department: {departmentApproval}
        </span>
        <span className={`approval-stage-badge ${getApprovalBadgeClass(hrApproval)}`}>HR: {hrApproval}</span>
        <span className={`approval-stage-badge ${getApprovalBadgeClass(managerApproval)}`}>
          Manager: {managerApproval}
        </span>
      </div>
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
          <span>HR Actor</span>
          <strong>{selectedLoanDetailRow.hrApprover || '—'}</strong>
        </div>
        <div className="detail-cell">
          <span>HR Comment</span>
          <strong>{selectedLoanDetailRow.hrComment || '—'}</strong>
        </div>
        <div className="detail-cell">
          <span>Manager Actor</span>
          <strong>{selectedLoanDetailRow.managerApprover || '—'}</strong>
        </div>
        <div className="detail-cell">
          <span>Manager Comment</span>
          <strong>{selectedLoanDetailRow.managerComment || '—'}</strong>
        </div>
      </div>
      {loanViewTab !== 'requests' ? (
        <div className="attendance-ops-form">
          <label>
            <span>Actor</span>
            <input
              value={(loanApprovalDrafts[selectedLoanDetailRow.id] || {}).actorName || appSettings.penaltyActorUsername || ''}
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
            {loanViewTab === 'hr' ? (
              <>
                <button
                  type="button"
                  className="mini-btn"
                  disabled={!canHrAct || saving}
                  onClick={() => handleHrLoanDecision(selectedLoanDetailRow.id, 'Approved')}
                >
                  Approve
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
          </div>
          {!canDepartmentAct && loanViewTab === 'department' ? (
            <p className="settings-help-text">This loan is no longer waiting for department approval.</p>
          ) : null}
          {loanViewTab === 'hr' && !canHrAct ? (
            <p className="settings-help-text">Department must approve first, and HR must still be Pending.</p>
          ) : null}
          {loanViewTab === 'manager' && !canManagerAct ? (
            <p className="settings-help-text">Department and HR must approve first, and Manager must still be Pending.</p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
