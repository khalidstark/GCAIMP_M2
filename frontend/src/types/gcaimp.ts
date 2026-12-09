export interface HealthStatus {
  status: string;
  service: string;
  databaseConnected: boolean;
  databaseName?: string;
  databaseError?: string;
}

export type SqlRow = Record<string, string | number | boolean | null>;
