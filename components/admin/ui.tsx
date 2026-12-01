import type { ReactNode } from 'react';

// Small presentational pieces of the admin design system. The classes live in
// app/admin/admin.css.

export function PageHeader({ title, subtitle, children }: {
  title: string;
  subtitle?: ReactNode;
  /** Actions, right-aligned. Put the primary action last. */
  children?: ReactNode;
}) {
  return (
    <header className="adm-header">
      <div className="adm-header-text">
        <h1 className="adm-title">{title}</h1>
        {subtitle && <p className="adm-subtitle">{subtitle}</p>}
      </div>
      {children && <div className="adm-header-actions">{children}</div>}
    </header>
  );
}

export function EmptyState({ title, children, action }: {
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="adm-empty">
      <p className="adm-empty-title">{title}</p>
      {children && <p className="adm-empty-text">{children}</p>}
      {action && <div className="adm-empty-action">{action}</div>}
    </div>
  );
}

export function StatTile({ label, value, note, trend }: {
  label: string;
  value: ReactNode;
  note?: ReactNode;
  trend?: 'up' | 'down';
}) {
  return (
    <div className="adm-stat">
      <p className="adm-stat-label">{label}</p>
      <p className="adm-stat-value">{value}</p>
      {note && <p className="adm-stat-note" data-trend={trend}>{note}</p>}
    </div>
  );
}

export function Notice({ tone = 'info', children, action }: {
  tone?: 'info' | 'error';
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className={`adm-notice${tone === 'error' ? ' adm-notice--error' : ''}`} role={tone === 'error' ? 'alert' : 'status'}>
      <p>{children}</p>
      {action}
    </div>
  );
}

/** Placeholder rows shown while a list loads for the first time. */
export function SkeletonRows({ rows = 6 }: { rows?: number }) {
  const widths = ['42%', '58%', '35%', '50%', '64%', '40%'];
  return (
    <div aria-hidden="true">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="adm-skel-row">
          <span className="adm-skel" style={{ width: widths[i % widths.length] }} />
          <span className="adm-skel" style={{ width: '4.5rem', marginLeft: 'auto' }} />
        </div>
      ))}
    </div>
  );
}
