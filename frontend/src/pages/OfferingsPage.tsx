import { gcaimpApi } from '../api/gcaimp';
import { SqlDataPanel } from '../components/SqlDataPanel';

export function OfferingsPage() {
  return (
    <div className="page-stack">
      <SqlDataPanel
        title="Semesters"
        endpointLabel="GET /api/offerings/semesters → dbo.Semester"
        loader={gcaimpApi.getSemesters}
      />
      <SqlDataPanel
        title="Accreditation Overview"
        endpointLabel="GET /api/offerings/accreditation/overview → dbo.GetAccreditationOverview()"
        loader={gcaimpApi.getAccreditationOverview}
      />
    </div>
  );
}
