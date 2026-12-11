import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { RichText, mentionHandlesIn, shortUrlLabel } from "@/components/pulse/rich-text";

const html = (body: string, mentions: string[] = []) =>
  renderToStaticMarkup(<RichText body={body} mentions={mentions} />);

describe("RichText links", () => {
  it("links http and https URLs with safe external attributes", () => {
    const out = html("Read https://example.com/page now");
    expect(out).toContain('href="https://example.com/page"');
    expect(out).toContain('target="_blank"');
    expect(out).toContain('rel="noopener noreferrer nofollow ugc"');
  });

  it("links www forms using https", () => {
    const out = html("www.nova.edu.ng/events");
    expect(out).toContain('href="https://www.nova.edu.ng/events"');
  });

  it("keeps trailing punctuation and unmatched brackets outside the link", () => {
    const out = html("See (https://example.com/a). And https://example.com/b, ok");
    expect(out).toContain('href="https://example.com/a"');
    expect(out).toContain('href="https://example.com/b"');
    expect(out).toContain("). And");
    expect(out).toContain(", ok");
  });

  it("shortens a very long URL label", () => {
    const long = `https://example.com/${"a".repeat(80)}`;
    const out = html(long);
    expect(out.replace(/href="[^"]*"/g, "")).not.toContain("a".repeat(60));
    expect(shortUrlLabel(long).length).toBeLessThan(60);
  });

  it("never links javascript:, data: or other schemes", () => {
    for (const candidate of [
      "javascript:alert(1)",
      "data:text/html;base64,PHNjcmlwdD4=",
      "vbscript:msgbox(1)",
      "file:///etc/passwd",
    ]) {
      const out = html(candidate);
      expect(out).not.toContain('href="javascript:');
      expect(out).not.toContain('href="data:');
      expect(out).not.toContain('href="vbscript:');
      expect(out).not.toContain('href="file:');
    }
  });

  it("escapes lookalike markup instead of rendering it", () => {
    const out = html('<img src=x onerror=alert(1)> <script>alert(2)</script>');
    expect(out).not.toContain("<img");
    expect(out).not.toContain("<script>");
    expect(out).toContain("&lt;img");
  });

  it("links a hashtag in-app", () => {
    expect(html("#CSC204 rocks")).toContain('href="/hashtag/csc204"');
  });
});

describe("resolved and unresolved mentions", () => {
  it("links only a mention the server resolved", () => {
    const out = html("Hi @aisha_bello and @fake_person", ["aisha_bello"]);
    expect(out).toContain('href="/profile/aisha_bello"');
    expect(out).not.toContain('href="/profile/fake_person"');
    expect(out).toContain("@fake_person");
  });

  it("does not treat an email address as a mention", () => {
    const out = html("mail me at person@example.com", ["example"]);
    expect(out).not.toContain('href="/profile/example"');
  });

  it("extracts handles for the resolver", () => {
    expect(mentionHandlesIn("Hi @Aisha_Bello and @tunde, not a@b.com")).toEqual(["aisha_bello", "tunde"]);
  });
});
