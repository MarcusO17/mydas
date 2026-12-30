import React from 'react';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';

export interface EnabledModules {
  dashboard: boolean;
  budget: boolean;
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
    name: 'Annual Budget Plan',
    tag: 'Planning',
    description:
      'Baseline + exceptions annual planning grid with collapsible Jan–Dec columns, custom editable groups, and inline category creation.',
    reads: 'v_annual_budget_plan',
  },
];

export const ModulesView: React.FC<ModulesViewProps> = ({ enabled, onToggle }) => {
  return (
    <div className="space-y-3">
      {MODULE_SPECS.map((mod, idx) => {
        const isOn = enabled[mod.key];
        return (
          <Card
            key={mod.key}
            className="motion-stagger flex items-center justify-between gap-6 p-5"
            style={{ '--stagger-index': idx } as React.CSSProperties}
          >
            <div className="flex-1 space-y-1.5">
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-semibold">{mod.name}</h3>
                <Badge variant="secondary">{mod.tag}</Badge>
              </div>
              <p className="text-xs leading-relaxed text-muted-foreground">{mod.description}</p>
              <div className="font-mono text-[10.5px] text-muted-foreground/80">
                Reads: {mod.reads}
              </div>
            </div>
            <div className="flex items-center gap-2.5">
              <span className="font-mono text-[11px] text-muted-foreground">
                {isOn ? 'Enabled' : 'Off'}
              </span>
              <Switch checked={isOn} onCheckedChange={() => onToggle(mod.key)} />
            </div>
          </Card>
        );
      })}

      <div className="rounded-md border bg-muted/50 px-4 py-3 font-mono text-[11px] leading-relaxed text-muted-foreground">
        <strong className="text-foreground">Zero lock-in:</strong> Toggling a module off simply
        hides its interface and skips computing its views. Every transaction, account, and budget
        allocation remains untouched in <code>data/ledger.jsonl</code>.
      </div>
    </div>
  );
};
