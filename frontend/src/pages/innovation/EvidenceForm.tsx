import { useRef, useState, type FormEvent } from 'react';
import { component4Api } from '../../api/component4';
import { problemOf } from '../../api/component5';
import type { NoticeState } from '../../components/Notice';
import { EVIDENCE_EXTENSIONS, validateEvidence, type EvidenceDraft } from '../../lib/initiatives';
import type { MilestoneRow } from '../../types/component4';

const ARTIFACT_TYPES = ['Document', 'Presentation', 'Dataset', 'Screenshot', 'Survey', 'Video', 'Other'];

interface Props {
  initiativeId: number;
  milestones: MilestoneRow[];
  onNotice: (notice: NoticeState) => void;
  onUploaded: (message: string) => void;
}

/** The "Add evidence" form inside an initiative's detail (spec: Initiatives c). */
export function EvidenceForm({ initiativeId, milestones, onNotice, onUploaded }: Props) {
  const [mode, setMode] = useState<EvidenceDraft['mode']>('file');
  const [title, setTitle] = useState('');
  const [artifactType, setArtifactType] = useState('');
  const [description, setDescription] = useState('');
  const [milestoneSeqNo, setMilestoneSeqNo] = useState<number | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  function reset() {
    setTitle('');
    setArtifactType('');
    setDescription('');
    setMilestoneSeqNo(null);
    setFile(null);
    setUrl('');
    if (fileInput.current) fileInput.current.value = '';
  }

  async function submit(event: FormEvent) {
    event.preventDefault();

    const problem = validateEvidence({ mode, title, description, file, url });
    if (problem) {
      onNotice({ kind: 'error', problem });
      return;
    }

    setBusy(true);
    try {
      const result = await component4Api.uploadEvidence(initiativeId, {
        title: title.trim(),
        artifactType: artifactType || null,
        description: description.trim() || null,
        milestoneSeqNo,
        file: mode === 'file' ? file : null,
        url: mode === 'link' ? url.trim() : null,
      });
      reset();
      onUploaded(result.message);
    } catch (err) {
      onNotice({ kind: 'error', problem: problemOf(err) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="form-grid" onSubmit={submit} aria-label="Add evidence">
      <fieldset className="span-all evidence-mode">
        <legend className="muted small">Evidence source</legend>
        <div className="evidence-options">
          <label>
            <input type="radio" name={`evidence-mode-${initiativeId}`} checked={mode === 'file'} onChange={() => setMode('file')} />
            Upload a file
          </label>
          <label>
            <input type="radio" name={`evidence-mode-${initiativeId}`} checked={mode === 'link'} onChange={() => setMode('link')} />
            Paste a link
          </label>
        </div>
      </fieldset>

      {mode === 'file' ? (
        <label className="span-all">
          File (up to 10 MB)
          <input
            ref={fileInput}
            type="file"
            accept={EVIDENCE_EXTENSIONS.join(',')}
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          />
        </label>
      ) : (
        <label className="span-all">
          Link
          <input type="url" value={url} placeholder="https://…" onChange={(e) => setUrl(e.target.value)} />
        </label>
      )}

      <label>
        Evidence title
        <input maxLength={150} value={title} placeholder="e.g. Lab survey results" onChange={(e) => setTitle(e.target.value)} />
      </label>

      <label>
        Type (optional)
        <select value={artifactType} onChange={(e) => setArtifactType(e.target.value)}>
          <option value="">Not specified</option>
          {ARTIFACT_TYPES.map((t) => <option key={t}>{t}</option>)}
        </select>
      </label>

      <label>
        For milestone (optional)
        <select
          value={milestoneSeqNo ?? ''}
          onChange={(e) => setMilestoneSeqNo(e.target.value ? Number(e.target.value) : null)}
        >
          <option value="">The initiative as a whole</option>
          {milestones.map((m) => (
            <option key={m.SeqNo} value={m.SeqNo}>#{m.SeqNo} · {m.Title}</option>
          ))}
        </select>
      </label>

      <label className="span-all">
        Description (optional)
        <textarea rows={2} maxLength={1000} value={description} onChange={(e) => setDescription(e.target.value)} />
      </label>

      <div className="form-actions span-all">
        <button type="submit" className="btn btn-primary" disabled={busy}>
          {busy && <span className="spinner" aria-hidden="true" />}
          {busy ? 'Uploading…' : 'Add evidence'}
        </button>
      </div>
    </form>
  );
}
