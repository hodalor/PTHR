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

export default function LeaveApprovalPanel({
  selectedLeaveDetailRow,
  leaveViewTab,
  leaveApprovalDrafts,
  setLeaveApprovalDrafts,
  leaveApprovalSavingId,
  appSettings,
  getApprovalBadgeClass,
  handleDepartmentLeaveDecision,
  handleHrLeaveDecision,
  handleManagerLeaveDecision,
}) {
  if (!selectedLeaveDetailRow) {
    return null;
  }
  const departmentApproval = normalizeStage(
    selectedLeaveDetailRow.departmentApproval || selectedLeaveDetailRow.supervisorApproval
  );
  const hrApproval = normalizeStage(selectedLeaveDetailRow.hrApproval);
  const managerApproval = normalizeStage(selectedLeaveDetailRow.managerApproval);
  const saving = leaveApprovalSavingId === selectedLeaveDetailRow.id;
  const canDepartmentAct = departmentApproval === 'Pending';
  const canHrAct = departmentApproval === 'Approved' && hrApproval === 'Pending';
  const canManagerAct =
    departmentApproval === 'Approved' && hrApproval === 'Approved' && managerApproval === 'Pending';

  return (
    <div className="penalty-action-card">
      <strong>Leave Approval Details</strong>
      <span>
        {selectedLeaveDetailRow.startDate} → {selectedLeaveDetailRow.endDate} • {selectedLeaveDetailRow.daysRequested}{' '}
        day(s) • {selectedLeaveDetailRow.type}
      </span>
      <span>{selectedLeaveDetailRow.reason || 'No reason provided.'}</span>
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
          <strong>{selectedLeaveDetailRow.departmentApprover || '—'}</strong>
        </div>
        <div className="detail-cell">
          <span>Department Comment</span>
          <strong>{selectedLeaveDetailRow.departmentComment || '—'}</strong>
        </div>
        <div className="detail-cell">
          <span>HR Actor</span>
          <strong>{selectedLeaveDetailRow.hrApprover || '—'}</strong>
        </div>
        <div className="detail-cell">
          <span>HR Comment</span>
          <strong>{selectedLeaveDetailRow.hrComment || '—'}</strong>
        </div>
        <div className="detail-cell">
          <span>Manager Actor</span>
          <strong>{selectedLeaveDetailRow.managerApprover || '—'}</strong>
        </div>
        <div className="detail-cell">
          <span>Manager Comment</span>
          <strong>{selectedLeaveDetailRow.managerComment || '—'}</strong>
        </div>
      </div>
      {leaveViewTab !== 'requests' ? (
        <div className="attendance-ops-form">
          <label>
            <span>Actor</span>
            <input
              value={
                (leaveApprovalDrafts[selectedLeaveDetailRow.id] || {}).actorName || appSettings.penaltyActorUsername || ''
              }
              onChange={(event) =>
                setLeaveApprovalDrafts((prev) => ({
                  ...prev,
                  [selectedLeaveDetailRow.id]: {
                    ...(prev[selectedLeaveDetailRow.id] || {}),
                    actorName: event.target.value,
                  },
                }))
              }
            />
          </label>
          <label>
            <span>Comment</span>
            <input
              value={(leaveApprovalDrafts[selectedLeaveDetailRow.id] || {}).comment || ''}
              onChange={(event) =>
                setLeaveApprovalDrafts((prev) => ({
                  ...prev,
                  [selectedLeaveDetailRow.id]: {
                    ...(prev[selectedLeaveDetailRow.id] || {}),
                    comment: event.target.value,
                  },
                }))
              }
            />
          </label>
          <div className="row-actions">
            {leaveViewTab === 'department' ? (
              <>
                <button
                  type="button"
                  className="mini-btn"
                  disabled={!canDepartmentAct || saving}
                  onClick={() => handleDepartmentLeaveDecision(selectedLeaveDetailRow.id, 'Approved')}
                >
                  Approve
                </button>
                <button
                  type="button"
                  className="mini-btn danger"
                  disabled={!canDepartmentAct || saving}
                  onClick={() => handleDepartmentLeaveDecision(selectedLeaveDetailRow.id, 'Rejected')}
                >
                  Reject
                </button>
              </>
            ) : null}
            {leaveViewTab === 'hr' ? (
              <>
                <button
                  type="button"
                  className="mini-btn"
                  disabled={!canHrAct || saving}
                  onClick={() => handleHrLeaveDecision(selectedLeaveDetailRow.id, 'Approved')}
                >
                  Approve
                </button>
                <button
                  type="button"
                  className="mini-btn danger"
                  disabled={!canHrAct || saving}
                  onClick={() => handleHrLeaveDecision(selectedLeaveDetailRow.id, 'Rejected')}
                >
                  Reject
                </button>
              </>
            ) : null}
            {leaveViewTab === 'manager' ? (
              <>
                <button
                  type="button"
                  className="mini-btn"
                  disabled={!canManagerAct || saving}
                  onClick={() => handleManagerLeaveDecision(selectedLeaveDetailRow.id, 'Approved')}
                >
                  Approve
                </button>
                <button
                  type="button"
                  className="mini-btn danger"
                  disabled={!canManagerAct || saving}
                  onClick={() => handleManagerLeaveDecision(selectedLeaveDetailRow.id, 'Rejected')}
                >
                  Reject
                </button>
              </>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
