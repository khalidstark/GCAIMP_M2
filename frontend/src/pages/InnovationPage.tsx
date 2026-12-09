import { gcaimpApi } from '../api/gcaimp';
import { SqlDataPanel } from '../components/SqlDataPanel';

export function InnovationPage() {
  return (
    <div className="page-stack">
      <SqlDataPanel
        title="Innovation Initiatives by Type"
        endpointLabel="GET /api/innovation/stats-by-type → dbo.GetInitiativeStatsByType()"
        loader={gcaimpApi.getInitiativeStatsByType}
      />
      <SqlDataPanel
        title="Educational & AI Tools"
        endpointLabel="GET /api/innovation/tools → dbo.Tool"
        loader={gcaimpApi.getTools}
      />
    </div>
  );
}
