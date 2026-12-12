import type { ReactNode } from 'react';

/** The sub-tab already names the view, so the title is kept for screen readers only. */
export function PageHead({ title, action }: { title: string; action?: ReactNode }) {
  return (
    <div className={action ? 'page-head' : 'page-head sr-head'}>
      <h2 className="sr-only">{title}</h2>
      {action}
    </div>
  );
}
