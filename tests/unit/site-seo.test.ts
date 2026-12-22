import { afterEach, describe, expect, it } from "vitest";
import sitemap from "@/app/sitemap";
import robots from "@/app/robots";

const original = process.env.APP_URL;
afterEach(() => {
  if (original === undefined) delete process.env.APP_URL;
  else process.env.APP_URL = original;
});

describe("public SEO routes", () => {
  it("builds absolute sitemap URLs from APP_URL and only lists public pages", () => {
    process.env.APP_URL = "https://campus.example/";
    const entries = sitemap();
    expect(entries.map((entry) => entry.url)).toEqual([
      "https://campus.example/",
      "https://campus.example/legal/terms",
      "https://campus.example/legal/privacy",
      "https://campus.example/legal/community-rules",
    ]);
    expect(
      entries.some((entry) =>
        /\/pulse|\/login|\/admin|\/platform/.test(entry.url),
      ),
    ).toBe(false);
  });

  it("publishes the sitemap URL on the configured origin and keeps app routes disallowed", () => {
    process.env.APP_URL = "https://campus.example";
    const result = robots();
    expect(result.sitemap).toBe("https://campus.example/sitemap.xml");
    const rule = Array.isArray(result.rules) ? result.rules[0] : result.rules;
    expect(rule?.disallow).toBe("/");
    expect(rule?.allow).toContain("/legal/");
  });

  it("omits the sitemap reference when APP_URL is not a valid URL", () => {
    process.env.APP_URL = "not-a-url";
    expect(robots().sitemap).toBeUndefined();
    expect(sitemap()[0]?.url).toBe("http://localhost:3000/");
  });
});
