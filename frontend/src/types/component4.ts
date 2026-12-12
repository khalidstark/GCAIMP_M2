// Row shapes returned by the Component 4 endpoints (InnovationController.cs).
// SQL rows arrive PascalCase, exactly as the columns are named in the database.
// Later steps add the initiative, milestone, evidence and training-session rows here.

export type ToolStatus = 'Approved' | 'Under Review' | 'Suspended';

/** GET /api/innovation/tools → dbo.Tool */
export interface ToolRow {
  ToolID: number;
  Name: string;
  Description: string | null;
  Category: string | null;
  Status: ToolStatus;
}
