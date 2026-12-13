import type { ApiProblem } from '../api/component5';

export type NoticeState =
  | { kind: 'success'; text: string }
  | { kind: 'error'; problem: ApiProblem }
  | null;

export function Notice({ notice, onClose }: { notice: NoticeState; onClose?: () => void }) {
  if (!notice) return null;

  if (notice.kind === 'success') {
    return (
      <div className="notice notice-success" role="status">
        <div>
          <strong>Done.</strong> {notice.text}
        </div>
        {onClose && <button type="button" className="notice-close" onClick={onClose} aria-label="Close">×</button>}
      </div>
    );
  }

  return (
    <div className="notice notice-error" role="alert">
      <div>
        <strong>{notice.problem.message}</strong>
        <p><span className="notice-label">Why:</span> {notice.problem.reason}</p>
        {notice.problem.steps && <p><span className="notice-label">How to fix:</span> {notice.problem.steps}</p>}
      </div>
      {onClose && <button type="button" className="notice-close" onClick={onClose} aria-label="Close">×</button>}
    </div>
  );
}
