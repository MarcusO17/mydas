import React from 'react';

export interface EnabledModules {
  dashboard: boolean;
  budget: boolean;
  rule503020: boolean;
}

interface ModulesViewProps {
  enabled: EnabledModules;
  onToggle: (key: keyof EnabledModules) => void;
}

interface ModuleSpec {
  key: keyof EnabledModules;
  name: string;
  tag: string;
  description: string;
  reads: string;
}

const MODULE_SPECS: ModuleSpec[] = [
  {
    key: 'dashboard',
    name: 'Dashboard Overview',
    tag: 'Read-only lens',
    description:
      'KPI cards (Net Cash Flow, Total Spent, Budget Remaining, Savings Rate), monthly cash-flow chart, category breakdown, and live Tracked vs. Budget summary.',
    reads: 'v_dashboard_kpis, v_monthly_cashflow, v_category_breakdown, v_budget_vs_actual',
  },
  {
    key: 'budget',
    name: 'Annual Budget (Plan & View)',
    tag: 'Planning + Tracking',
    description:
      'Full-year 12-month spreadsheet-style planning grid (Jan–Dec across Income, Expenses, Savings with zero-based unassigned status) paired with a monthly Tracked vs. Budget view.',
    reads: 'v_annual_budget_plan, v_budget_vs_actual, v_unbudgeted_spend',
  },
  {
    key: 'rule503020',
    name: '50 / 30 / 20 Rule',
    tag: 'Mental-model lens',
    description:
      'Classifies your actual ledger expenses into Needs (50%), Wants (30%), and Savings (20%) relative to monthly income. Adds the 50 / 30 / 20 tab inside Budget.',
    reads: 'v_monthly_cashflow, v_category_breakdown',
  },
];

export const ModulesView: React.FC<ModulesViewProps> = ({ enabled, onToggle }) => {
  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Modules</h1>
          <div className="page-subtitle">
            Attach or detach financial mental models · Ledger core is always on
          </div>
        </div>
      </div>

      <div className="module-list">
        {MODULE_SPECS.map((mod) => {
          const isOn = enabled[mod.key];
          return (
            <div key={mod.key} className="module-card">
              <div style={{ flex: 1 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 6 }}>
                  <h2 className="card-title" style={{ margin: 0 }}>
                    {mod.name}
                  </h2>
                  <span className="tag-pill">{mod.tag}</span>
                </div>
                <p
                  style={{
                    fontFamily: 'var(--font-serif)',
                    fontSize: 14,
                    color: 'var(--text-secondary)',
                    margin: '0 0 8px',
                    lineHeight: 1.45,
                  }}
                >
                  {mod.description}
                </p>
                <div className="mono" style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                  Reads: {mod.reads}
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={isOn}
                className={`toggle-btn ${isOn ? 'on' : ''}`}
                onClick={() => onToggle(mod.key)}
              >
                {isOn ? 'Enabled' : 'Disabled'}
              </button>
            </div>
          );
        })}
      </div>

      <div className="lens-note">
        <strong>Zero lock-in:</strong> Toggling a module off simply hides its interface and skips
        computing its views. Every transaction, account, and budget allocation remains untouched in{' '}
        <code>data/ledger.jsonl</code>.
      </div>
    </div>
  );
};
