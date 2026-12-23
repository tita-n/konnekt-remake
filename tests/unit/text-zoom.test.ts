import { describe, expect, it } from "vitest";
import { buttonSizes } from "@/components/ui/button-styles";

describe("text zoom friendly controls", () => {
  it("buttons use minimum heights and padding so labels can grow with text size", () => {
    for (const recipe of Object.values(buttonSizes)) {
      expect(recipe).toContain("min-h-");
      expect(recipe).not.toMatch(/(?:^|\s)h-(?:11|12)(?:\s|$)/);
      expect(recipe).toMatch(/(?:^|\s)py-/);
    }
  });
});
