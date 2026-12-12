import { useCallback, useEffect, useMemo, useState } from 'react';
import { ROLES, type ApiProblem, type Session } from '../api/component5';
import { Notice, type NoticeState } from '../components/Notice';
import {
  InstructorAssessmentsPanel,
  InstructorIloMappingPanel,
} from '../components/outcomes/InstructorOutcomesPanels';
import {
  ReviewerAttainmentPanel,
  ReviewerMappingsMapPanel,
} from '../components/outcomes/ReviewerOutcomesPanels';
import '../outcomes.css';

type OutcomesSubTab =
  | 'instructor-ilos'
  | 'instructor-assessments'
  | 'reviewer-mappings'
  | 'reviewer-attainment';

interface SubTabDef {
  key: OutcomesSubTab;
  label: string;
}

export function OutcomesPage({ session }: { session: Session }) {
  const isInstructor = session.roles.includes(ROLES.instructor);
  const isReviewer = session.roles.includes(ROLES.reviewer);

  const availableTabs = useMemo<SubTabDef[]>(() => {
    const tabs: SubTabDef[] = [];
    if (isInstructor) {
      tabs.push(
        { key: 'instructor-ilos', label: 'Course ILOs & Mapping' },
        { key: 'instructor-assessments', label: 'Assessments & Corrective Actions' },
      );
    }
    if (isReviewer) {
      tabs.push(
        { key: 'reviewer-mappings', label: 'Mapping Review & Curriculum Map' },
        { key: 'reviewer-attainment', label: 'PLO Attainment & Trends' },
      );
    }
    return tabs;
  }, [isInstructor, isReviewer]);

  const [subTab, setSubTab] = useState<OutcomesSubTab>(
    availableTabs[0]?.key ?? 'instructor-ilos',
  );
  const [jumpCourseCode, setJumpCourseCode] = useState<string | undefined>(undefined);
  const [notice, setNotice] = useState<NoticeState>(null);

  useEffect(() => {
    if (availableTabs.length > 0 && !availableTabs.some((t) => t.key === subTab)) {
      setSubTab(availableTabs[0].key);
    }
  }, [availableTabs, subTab]);

  const handleSuccess = useCallback((text: string) => {
    setNotice({ kind: 'success', text });
  }, []);

  const handleError = useCallback((problem: ApiProblem) => {
    setNotice({ kind: 'error', problem });
  }, []);

  function navigateToMapping(courseCode: string) {
    setJumpCourseCode(courseCode);
    setSubTab('instructor-ilos');
  }

  return (
    <div className="page-stack">
      <div className="page-head">
        <div>
          <p className="eyebrow">Learning Outcomes &amp; Assessment</p>
          <h2>Outcomes &amp; Attainment</h2>
          <p className="muted">
            Manage course ILOs, align outcomes to program PLOs, record offering assessments, and monitor PLO attainment.
          </p>
        </div>
      </div>

      {availableTabs.length > 1 && (
        <div className="subtabs" role="tablist" aria-label="Outcomes sections">
          {availableTabs.map((tab) => (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={subTab === tab.key}
              className={subTab === tab.key ? 'subtab active' : 'subtab'}
              onClick={() => {
                setNotice(null);
                setSubTab(tab.key);
              }}
            >
              {tab.label}
            </button>
          ))}
        </div>
      )}

      <Notice notice={notice} onClose={() => setNotice(null)} />

      {subTab === 'instructor-ilos' && isInstructor && (
        <InstructorIloMappingPanel
          initialCourseCode={jumpCourseCode}
          onSuccess={handleSuccess}
          onError={handleError}
        />
      )}

      {subTab === 'instructor-assessments' && isInstructor && (
        <InstructorAssessmentsPanel
          onNavigateToMapping={navigateToMapping}
          onSuccess={handleSuccess}
          onError={handleError}
        />
      )}

      {subTab === 'reviewer-mappings' && isReviewer && (
        <ReviewerMappingsMapPanel
          onSuccess={handleSuccess}
          onError={handleError}
        />
      )}

      {subTab === 'reviewer-attainment' && isReviewer && (
        <ReviewerAttainmentPanel onError={handleError} />
      )}
    </div>
  );
}
