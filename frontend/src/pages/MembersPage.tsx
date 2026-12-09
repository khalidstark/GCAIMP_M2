import { gcaimpApi } from '../api/gcaimp';
import { SqlDataPanel } from '../components/SqlDataPanel';

export function MembersPage() {
  return (
    <div className="page-stack">
      <SqlDataPanel
        title="Faculty Member Statistics"
        endpointLabel="GET /api/members/faculty-stats → dbo.GetFacultyMemberStats()"
        loader={gcaimpApi.getFacultyMemberStats}
      />
    </div>
  );
}
