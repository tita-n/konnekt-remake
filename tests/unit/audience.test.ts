import { describe, expect, it } from "vitest";
import { buildStudentPath, canSee, type StudentPath } from "@/lib/domain/academic";
import {
  canSeeAudience,
  deriveAudienceKind,
  isLegacyAudience,
  levelsPhrase,
  normalizeAudienceLevels,
  publicAudienceLabel,
  viewerLevelFromPath,
  visibleAudienceConditions,
  visibleScopePaths,
} from "@/lib/domain/audience";

const UNI = "uni_nova";
const OTHER_UNI = "uni_other";
const COLLEGE = "college_eng";
const FACULTY = "faculty_soft";
const DEPT = "dept_swe";
const OTHER_DEPT = "dept_civil";

function path(level = 300, options: { college?: boolean; faculty?: boolean } = {}): StudentPath {
  return buildStudentPath({
    universityId: UNI,
    college: options.college === false ? null : { id: COLLEGE, name: "Engineering" },
    faculty: options.faculty === false ? null : { id: FACULTY, name: "Software" },
    department: { id: DEPT, name: "Software Engineering" },
    level,
  });
}

const LEVELS = [100, 200, 300, 400, 500];

/** Every viewer shape the product supports, including skipped layers. */
const viewers: Array<{ name: string; path: StudentPath }> = [
  ...LEVELS.map((level) => ({ name: `full ${level}`, path: path(level) })),
  ...LEVELS.map((level) => ({ name: `no college ${level}`, path: path(level, { college: false }) })),
  ...LEVELS.map((level) => ({
    name: `department only ${level}`,
    path: buildStudentPath({
      universityId: UNI,
      department: { id: DEPT, name: "Software Engineering" },
      level,
    }),
  })),
  {
    name: "other department",
    path: buildStudentPath({
      universityId: UNI,
      college: { id: COLLEGE, name: "Engineering" },
      faculty: { id: FACULTY, name: "Software" },
      department: { id: OTHER_DEPT, name: "Civil" },
      level: 300,
    }),
  },
  { name: "other university", path: buildStudentPath({ universityId: OTHER_UNI, department: { id: DEPT, name: "SWE" }, level: 300 }) },
];

describe("exhaustive audience visibility matrix", () => {
  it("agrees with the stated rule for every viewer and scope/level combination", () => {
    for (const viewer of viewers) {
      const level = viewerLevelFromPath(viewer.path);
      const scopes = [
        ["PUBLIC"],
        ...viewer.path.slice(0, -1).map((_, index) => viewer.path.slice(0, index + 1).map(String)),
      ];
      // A broad matrix also includes prefixes that are not the viewer's own.
      const extraScopes = [
        [UNI, "another-college"],
        [UNI, COLLEGE, "another-faculty"],
        [UNI, COLLEGE, FACULTY, OTHER_DEPT],
        [OTHER_UNI],
        [OTHER_UNI, COLLEGE],
        [],
      ];
      const levelSets: number[][] = [[], [100], [200], [300], [400], [100, 200], [100, 300, 500], [200, 400]];
      for (const scope of [...scopes, ...extraScopes]) {
        for (const levels of levelSets) {
          const expected =
            level !== null &&
            scope.length > 0 &&
            (levels.length === 0 || levels.includes(level)) &&
            (scope.length === 1 && scope[0] === "PUBLIC"
              ? true
              : scope.length < viewer.path.length &&
                scope.every((segment, index) => String(segment) === String(viewer.path[index])));
          expect(
            canSeeAudience(viewer.path, { path: scope, levels }),
            `${viewer.name} / ${JSON.stringify(scope)} / ${JSON.stringify(levels)}`,
          ).toBe(Boolean(expected));
        }
      }
    }
  });

  it("evaluates the level at read time, so promotion closes old targets", () => {
    const scope = { path: [UNI, COLLEGE], levels: [100] };
    expect(canSeeAudience(path(100), scope)).toBe(true);
    expect(canSeeAudience(path(200), scope)).toBe(false);
    const promoted = path(200);
    expect(canSeeAudience(promoted, { path: [UNI, COLLEGE], levels: [200] })).toBe(true);
  });

  it("never treats a level segment as a scope node", () => {
    const audience = { path: path(300).map(String), levels: [] };
    expect(canSeeAudience(path(300), audience)).toBe(false);
  });

  it("is tenant-agnostic but path-exact for another university", () => {
    expect(canSeeAudience(path(300), { path: [OTHER_UNI, COLLEGE], levels: [] })).toBe(false);
    expect(canSeeAudience(path(300), { path: [OTHER_UNI], levels: [300] })).toBe(false);
  });
});

describe("legacy mapping equivalence", () => {
  it("maps every legacy audience to exactly the same visible set", () => {
    const viewer = path(300);
    const legacy: Array<{ name: string; old: string[]; scope: { path: string[]; levels: number[] } }> = [
      { name: "public", old: ["PUBLIC"], scope: { path: ["PUBLIC"], levels: [] } },
      { name: "college", old: [UNI, COLLEGE], scope: { path: [UNI, COLLEGE], levels: [] } },
      { name: "faculty", old: [UNI, COLLEGE, FACULTY], scope: { path: [UNI, COLLEGE, FACULTY], levels: [] } },
      { name: "department", old: [UNI, COLLEGE, FACULTY, DEPT], scope: { path: [UNI, COLLEGE, FACULTY, DEPT], levels: [] } },
      {
        name: "level",
        old: [UNI, COLLEGE, FACULTY, DEPT, "300"],
        scope: { path: [UNI, COLLEGE, FACULTY, DEPT], levels: [300] },
      },
      {
        name: "level 200",
        old: [UNI, COLLEGE, FACULTY, DEPT, "200"],
        scope: { path: [UNI, COLLEGE, FACULTY, DEPT], levels: [200] },
      },
    ];
    for (const entry of legacy) {
      for (const candidate of viewers) {
        expect(
          canSeeAudience(candidate.path, entry.scope),
          `${entry.name} / ${candidate.name}`,
        ).toBe(entry.old[0] === "PUBLIC" || canSee(candidate.path, entry.old));
      }
    }
    expect(isLegacyAudience({ path: ["PUBLIC"], levels: [] }, viewer)).toBe(true);
    expect(isLegacyAudience({ path: [UNI, COLLEGE, FACULTY, DEPT], levels: [300] }, viewer)).toBe(true);
  });

  it("classifies the four presets as legacy and advanced combinations as not", () => {
    const viewer = path(300);
    expect(isLegacyAudience({ path: ["PUBLIC"], levels: [] }, viewer)).toBe(true);
    expect(isLegacyAudience({ path: [UNI, COLLEGE, FACULTY, DEPT], levels: [] }, viewer)).toBe(true);
    expect(isLegacyAudience({ path: [UNI, COLLEGE, FACULTY, DEPT], levels: [300] }, viewer)).toBe(true);
    expect(isLegacyAudience({ path: [UNI, COLLEGE], levels: [100] }, viewer)).toBe(false);
    expect(isLegacyAudience({ path: [UNI, COLLEGE, FACULTY, DEPT], levels: [100, 300] }, viewer)).toBe(false);
    expect(isLegacyAudience({ path: [UNI, COLLEGE], levels: [] }, viewer)).toBe(true);
  });

  it("derives PUBLIC, LEVEL and CUSTOM while keeping legacy layer names", () => {
    expect(deriveAudienceKind({ path: ["PUBLIC"], levels: [], scopeLayer: "university" })).toBe("PUBLIC");
    expect(deriveAudienceKind({ path: [UNI, COLLEGE], levels: [], scopeLayer: "college" })).toBe("COLLEGE");
    expect(deriveAudienceKind({ path: [UNI, COLLEGE, FACULTY], levels: [], scopeLayer: "faculty" })).toBe("FACULTY");
    expect(deriveAudienceKind({ path: [UNI, COLLEGE, FACULTY, DEPT], levels: [], scopeLayer: "department" })).toBe("DEPARTMENT");
    expect(deriveAudienceKind({ path: [UNI, COLLEGE, FACULTY, DEPT], levels: [300], scopeLayer: "department" })).toBe("LEVEL");
    expect(deriveAudienceKind({ path: [UNI, COLLEGE], levels: [100, 200], scopeLayer: "college" })).toBe("CUSTOM");
    expect(deriveAudienceKind({ path: ["PUBLIC"], levels: [100], scopeLayer: "university" })).toBe("CUSTOM");
  });
});

describe("scope and level plumbing", () => {
  it("normalizes levels to unique, sorted, valid class years", () => {
    expect(normalizeAudienceLevels([200, 100, 100, 999, 50, "300", "x"])).toEqual([100, 200, 300]);
    expect(normalizeAudienceLevels(undefined)).toEqual([]);
  });

  it("drops the trailing level from visible scope paths", () => {
    expect(visibleScopePaths(path(300))).toEqual([
      ["PUBLIC"],
      [UNI, COLLEGE],
      [UNI, COLLEGE, FACULTY],
      [UNI, COLLEGE, FACULTY, DEPT],
    ]);
  });

  it("builds a filter with the level predicate in the same clause as the path", () => {
    const filter = { OR: visibleAudienceConditions(path(300)) };
    const pathClauses = filter.OR.filter((clause) => "audiencePath" in clause);
    // Public, three scope prefixes, their three level-narrowed variants, and the
    // university-wide "PUBLIC" scope narrowed to the viewer's level.
    expect(pathClauses).toHaveLength(7);
    expect(pathClauses.filter((clause) => "has" in clause.audienceLevels)).toHaveLength(4);
    expect(filter.OR[0]).toEqual({ audienceKind: "PUBLIC", audienceLevels: { equals: [] } });
    expect(pathClauses).toContainEqual({
      audiencePath: { equals: ["PUBLIC"] },
      audienceLevels: { has: 300 },
    });
  });

  it("renders plain-language level phrases", () => {
    expect(levelsPhrase([])).toBe("All levels");
    expect(levelsPhrase([100])).toBe("100 level");
    expect(levelsPhrase([100, 200])).toBe("100 and 200 level");
    expect(levelsPhrase([200, 100, 300])).toBe("100, 200 and 300 level");
  });
});


describe("public audience label", () => {
  it("uses one Public label with the university name when known", () => {
    expect(publicAudienceLabel("Nova University")).toBe("Public · Nova University");
    expect(publicAudienceLabel("  Nova University  ")).toBe("Public · Nova University");
    expect(publicAudienceLabel()).toBe("Public");
    expect(publicAudienceLabel("")).toBe("Public");
  });
});
