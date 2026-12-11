import { describe, expect, it } from "vitest";
import {
  accentCssVars,
  checkAccentContrast,
  contrastRatio,
  deriveDarkAccents,
  normalizeHex,
  parseHex,
  readableOn,
  relativeLuminance,
} from "@/lib/domain/color";

const PARTIALS = [
  "",
  " ",
  "#",
  "##",
  "#1",
  "#1b",
  "#1b7",
  "#1b7f",
  "#1b7f5",
  "#1b7f5a",
  "1b7",
  "1b7f5a",
  "#12345",
  "#1234567",
  "#gggggg",
  "#12 34 56",
  "javascript:alert(1)",
  "red",
  "#fff; background:url(x)",
];

describe("normalizeHex never throws and only accepts real colours", () => {
  it.each(PARTIALS)("handles %j", (input) => {
    expect(() => normalizeHex(input)).not.toThrow();
  });

  it("accepts #RGB and #RRGGBB with or without a hash", () => {
    expect(normalizeHex("#1b7")).toBe("#11bb77");
    expect(normalizeHex("1B7")).toBe("#11bb77");
    expect(normalizeHex("  #1B7F5A  ")).toBe("#1b7f5a");
    expect(normalizeHex("1b7f5a")).toBe("#1b7f5a");
  });

  it("rejects partial and non-hex strings", () => {
    for (const input of ["", "#", "#1b7f5", "#12345", "#gggggg", "red", "javascript:alert(1)"]) {
      expect(normalizeHex(input)).toBeNull();
    }
  });
});

describe("colour maths degrades instead of crashing", () => {
  it.each(PARTIALS)("does not throw for %j", (input) => {
    expect(() => parseHex(input)).not.toThrow();
    expect(() => relativeLuminance(input)).not.toThrow();
    expect(() => contrastRatio(input, "#ffffff")).not.toThrow();
    expect(() => readableOn(input)).not.toThrow();
    expect(() => checkAccentContrast(input)).not.toThrow();
    expect(() => deriveDarkAccents(input)).not.toThrow();
    expect(() => accentCssVars(input)).not.toThrow();
  });

  it("keeps defined output for an invalid accent", () => {
    expect(parseHex("#1b")).toBeNull();
    expect(relativeLuminance("#1b")).toBe(0);
    expect(contrastRatio("#1b", "#fff")).toBe(0);
    expect(readableOn("#1b")).toBe("#0C1411");
    expect(checkAccentContrast("#1b").passes).toBe(false);
    expect(accentCssVars("#1b")["--accent"]).toBe("#4f46e5");
  });

  it("still computes real contrast for valid colours", () => {
    expect(contrastRatio("#000000", "#FFFFFF")).toBe(21);
    expect(readableOn("#FFFFFF")).toBe("#0C1411");
    expect(readableOn("#000000")).toBe("#FFFFFF");
  });
});
