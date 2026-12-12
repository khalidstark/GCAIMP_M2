import type { ReactNode } from 'react';

export function PageHead({ eyebrow, title, text, action }: {
  eyebrow: string;
  title: string;
  text: string;
  action?: ReactNode;
}) {
  return (
    <div className="page-head">
      <div>
        <p className="eyebrow">{eyebrow}</p>
        <h2>{title}</h2>
        <p className="muted">{text}</p>
      </div>
      {action}
    </div>
  );
}
