import { gcaimpApi } from '../../api/gcaimp';
import { SqlDataPanel } from '../../components/SqlDataPanel';

export function CatalogView() {
  return (
    <div className="page-stack">
      <SqlDataPanel
        title="Academic Programs"
        endpointLabel="GET /api/curriculum/programs → dbo.Program"
        loader={gcaimpApi.getPrograms}
      />
      <SqlDataPanel
        title="Courses Catalog"
        endpointLabel="GET /api/curriculum/courses → dbo.Course"
        loader={gcaimpApi.getCourses}
      />
    </div>
  );
}
