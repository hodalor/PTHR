import React from 'react';
import { MISCONDUCT_AMOUNT_TYPES, createMisconductRuleId } from './misconductUtils';

export default function MisconductRulesEditor({ rules, onChange, currency }) {
  const list = Array.isArray(rules) ? rules : [];

  const updateRule = (ruleId, patch) => {
    onChange(list.map((rule) => (rule.id === ruleId ? { ...rule, ...patch } : rule)));
  };

  const addRule = () => {
    onChange([
      ...list,
      { id: createMisconductRuleId(), name: '', amountType: 'fixed', amount: 0, description: '' },
    ]);
  };

  return (
    <div className="misconduct-rules">
      <div className="misconduct-rules-head">
        <div>
          <h4 className="settings-subtitle">Misconduct Deductions</h4>
          <p className="settings-help-text">
            Set a deduction for each kind of misconduct. When HR records a misconduct on the Payroll page, the amount is
            added to that employee&apos;s open payroll and shows on the payslip immediately. Percentages use the
            employee&apos;s basic pay and working days.
          </p>
        </div>
        <button type="button" className="primary-btn" onClick={addRule}>
          + Add misconduct type
        </button>
      </div>
      {list.length === 0 ? (
        <p className="misconduct-empty">No misconduct types yet. Add e.g. &quot;Insubordination&quot;, &quot;Damage to property&quot;.</p>
      ) : (
        <div className="misconduct-rules-table-wrap">
          <table className="misconduct-rules-table">
            <thead>
              <tr>
                <th>Misconduct</th>
                <th>Deduction type</th>
                <th>Amount {currency ? `(${currency} or %)` : ''}</th>
                <th>Description</th>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {list.map((rule) => (
                <tr key={rule.id}>
                  <td>
                    <input
                      value={rule.name || ''}
                      placeholder="e.g. Insubordination"
                      onChange={(event) => updateRule(rule.id, { name: event.target.value })}
                    />
                  </td>
                  <td>
                    <select
                      className="filter-select"
                      value={rule.amountType || 'fixed'}
                      onChange={(event) => updateRule(rule.id, { amountType: event.target.value })}
                    >
                      {MISCONDUCT_AMOUNT_TYPES.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={rule.amount ?? 0}
                      onChange={(event) => updateRule(rule.id, { amount: Math.max(0, Number(event.target.value) || 0) })}
                    />
                  </td>
                  <td>
                    <input
                      value={rule.description || ''}
                      placeholder="Optional"
                      onChange={(event) => updateRule(rule.id, { description: event.target.value })}
                    />
                  </td>
                  <td>
                    <button
                      type="button"
                      className="mini-btn danger"
                      onClick={() => onChange(list.filter((item) => item.id !== rule.id))}
                    >
                      Remove
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="misconduct-empty">Remember to click &quot;Save General Settings&quot; after changing misconduct types.</p>
    </div>
  );
}
