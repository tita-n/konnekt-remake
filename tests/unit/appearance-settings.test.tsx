import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { AppearanceProvider } from "@/components/providers/appearance-provider";
import { AppearanceSettings } from "@/components/settings/appearance-settings";

describe("Appearance settings", () => {
  it("renders one theme control per option and no duplicate segmented control", () => {
    const html = renderToStaticMarkup(
      <AppearanceProvider>
        <AppearanceSettings />
      </AppearanceProvider>,
    );
    expect((html.match(/aria-pressed=/g) ?? []).length).toBe(3);
    expect(html).not.toContain('role="radiogroup"');
    expect(html).not.toContain("Surfaces are currently");
  });
});
