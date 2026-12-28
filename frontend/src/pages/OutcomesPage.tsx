import { useCallback, useEffect, useMemo, useState, type CSSProperties } from 'react';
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

export function OutcomesPage({ session, initialView }: { session: Session; initialView?: string }) {
  const isInstructor = session.roles.includes(ROLES.instructor);
  const isReviewer = session.roles.includes(ROLES.reviewer);

  const availableTabs = useMemo<SubTabDef[]>(() => {
    const tabs: SubTabDef[] = [];
    if (isInstructor) {
      tabs.push(
        { key: 'instructor-ilos', label: 'Outcomes and mapping' },
        { key: 'instructor-assessments', label: 'Results' },
      );
    }
    if (isReviewer) {
      tabs.push(
        { key: 'reviewer-mappings', label: 'Curriculum map' },
        { key: 'reviewer-attainment', label: 'Attainment' },
      );
    }
    return tabs;
  }, [isInstructor, isReviewer]);

  const [subTab, setSubTab] = useState<OutcomesSubTab>(
    availableTabs.find((t) => t.key === initialView)?.key ?? availableTabs[0]?.key ?? 'instructor-ilos',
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
      <h2 className="sr-only">Outcomes &amp; Attainment</h2>

      {availableTabs.length > 1 && (
        <div
          className="subtabs"
          role="tablist"
          aria-label="Outcomes sections"
          style={{ '--n': availableTabs.length, '--i': availableTabs.findIndex((t) => t.key === subTab) } as CSSProperties}
        >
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
