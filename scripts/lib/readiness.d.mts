export type ReadinessStatus = "PASS" | "FAIL" | "MANUAL";

export interface ReadinessRow {
  id: string;
  status: ReadinessStatus;
  detail: string;
}

export const REQUIRED_SCRIPTS: string[];

export function staticReadinessChecks(
  root?: string,
  exists?: (path: string) => boolean,
): ReadinessRow[];

export function testReportCount(
  file: string,
  read?: (file: string, encoding: "utf8") => string,
): { total: number; failed: number } | null;
