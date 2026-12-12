import { describe, expect, it } from "vitest";
import {
  assertProductionBootstrapEnvironment,
  parseAcademicCsv,
  parseUniversityConfig,
} from "../../scripts/production-bootstrap-lib";

const CONFIG = {
  name: "University of Lagos",
  shortName: "UNILAG",
  slug: "unilag",
  accentColor: "#147A57",
  timezone: "Africa/Lagos",
  studentEmailDomains: ["student.unilag.edu.ng", "unilag.edu.ng"],
  matricPattern: "^\\d{2}/\\d{4,5}/\\d{3}$",
};

const ENV = {
  DEPLOY_ENVIRONMENT: "production",
  NODE_ENV: "production",
  APP_URL: "https://getkonnekt.com",
  DATABASE_URL: "postgresql://user:pass@db.example/konnekt",
  RESEND_API_KEY: "re_test",
  EMAIL_FROM: "Konnekt <hello@getkonnekt.com>",
  PRODUCTION_UNIVERSITY_JSON: JSON.stringify(CONFIG),
  PRODUCTION_ACADEMIC_CSV: "COLLEGE,Engineering,,\nDEPARTMENT,Software,Engineering,100|200",
  PRODUCTION_UNIVERSITY_ADMIN_EMAIL: "admin@unilag.edu.ng",
  PRODUCTION_PLATFORM_ADMIN_EMAIL: "admin@getkonnekt.com",
};

describe("production bootstrap environment guard", () => {
  it("accepts an explicit production run", () => {
    expect(() => assertProductionBootstrapEnvironment(ENV)).not.toThrow();
  });

  it("refuses anything not explicitly production", () => {
    expect(() => assertProductionBootstrapEnvironment({ ...ENV, DEPLOY_ENVIRONMENT: "staging" })).toThrow(/production/);
    expect(() => assertProductionBootstrapEnvironment({ ...ENV, NODE_ENV: "development" })).toThrow(/NODE_ENV/);
    expect(() => assertProductionBootstrapEnvironment({ ...ENV, VERCEL_ENV: "preview" })).toThrow(/VERCEL_ENV/);
  });

  it("refuses a demo seed flag and a plain-http origin", () => {
    expect(() => assertProductionBootstrapEnvironment({ ...ENV, ALLOW_DEMO_SEED: "1" })).toThrow(/demo/i);
    expect(() => assertProductionBootstrapEnvironment({ ...ENV, APP_URL: "http://getkonnekt.com" })).toThrow(/https/);
  });

  it("refuses to run without the university config or CSV", () => {
    expect(() => assertProductionBootstrapEnvironment({ ...ENV, PRODUCTION_UNIVERSITY_JSON: "" })).toThrow(
      /PRODUCTION_UNIVERSITY_JSON/,
    );
    expect(() => assertProductionBootstrapEnvironment({ ...ENV, PRODUCTION_ACADEMIC_CSV: "" })).toThrow(
      /PRODUCTION_ACADEMIC_CSV/,
    );
  });

  it("never creates a demo password", async () => {
    const source = await import("node:fs/promises").then((fs) =>
      fs.readFile("scripts/production-bootstrap-lib.ts", "utf8"),
    );
    expect(source).not.toContain("KonnektDemo123");
  });
});

describe("production university config", () => {
  it("accepts a complete config and normalizes domains", () => {
    const parsed = parseUniversityConfig(JSON.stringify({ ...CONFIG, studentEmailDomains: ["UNILAG.edu.ng"] }));
    expect(parsed.slug).toBe("unilag");
    expect(parsed.studentEmailDomains).toEqual(["unilag.edu.ng"]);
    expect(parsed.status).toBe("ACTIVE");
    expect(parsed.idCardEnabled).toBe(true);
    expect(parsed.vouchingEnabled).toBe(false);
  });

  it("rejects a bad slug, colour, timezone, domain or regex", () => {
    expect(() => parseUniversityConfig(JSON.stringify({ ...CONFIG, slug: "Uni lag" }))).toThrow(/slug/);
    expect(() => parseUniversityConfig(JSON.stringify({ ...CONFIG, accentColor: "green" }))).toThrow(/accentColor/);
    expect(() => parseUniversityConfig(JSON.stringify({ ...CONFIG, timezone: "Mars/Olympus" }))).toThrow(/timezone/);
    expect(() => parseUniversityConfig(JSON.stringify({ ...CONFIG, studentEmailDomains: [] }))).toThrow(/studentEmailDomains/);
    expect(() => parseUniversityConfig(JSON.stringify({ ...CONFIG, matricPattern: "[" }))).toThrow(/matricPattern/);
  });

  it("rejects a non-JSON or missing field", () => {
    expect(() => parseUniversityConfig("not json")).toThrow(/JSON/);
    expect(() => parseUniversityConfig(JSON.stringify({ name: "Only" }))).toThrow(/shortName/);
  });
});

describe("academic CSV", () => {
  it("parses a tree with an optional header and levels", () => {
    const rows = parseAcademicCsv(
      "type,name,parent,levels\nCOLLEGE,Engineering,,\nFACULTY,Computing,Engineering,\nDEPARTMENT,Software,Computing,100|200|300\n",
    );
    expect(rows).toHaveLength(3);
    expect(rows.find((row) => row.name === "Software")).toMatchObject({
      type: "DEPARTMENT",
      parent: "Computing",
      levels: [100, 200, 300],
    });
  });

  it("treats a dash parent as a root", () => {
    expect(parseAcademicCsv("COLLEGE,Engineering,-,")[0]!.parent).toBeNull();
  });

  it("rejects duplicate names, unknown parents and self-parents", () => {
    expect(() => parseAcademicCsv("COLLEGE,A,,\nFACULTY,A,,")).toThrow(/duplicate/);
    expect(() => parseAcademicCsv("DEPARTMENT,Software,Nowhere,100")).toThrow(/unknown parent/);
    expect(() => parseAcademicCsv("COLLEGE,A,A,")).toThrow(/own parent/);
  });

  it("rejects an unknown type, invalid level or levels on a non-department", () => {
    expect(() => parseAcademicCsv("SCHOOL,A,,")).toThrow(/unknown type/);
    expect(() => parseAcademicCsv("DEPARTMENT,A,,abc")).toThrow(/invalid level/);
    expect(() => parseAcademicCsv("COLLEGE,A,,100")).toThrow(/only departments/);
  });
});
