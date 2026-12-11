// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import RouteError from "@/app/error";
import GlobalError from "@/app/global-error";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("error boundaries", () => {
  it("shows a friendly recovery screen with Reload, Try again and Pulse", () => {
    const reset = vi.fn();
    render(<RouteError error={Object.assign(new Error("secret internal detail"), { digest: "abc123" })} reset={reset} />);
    expect(screen.getByRole("heading", { name: "Something went wrong" })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Reload/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Go to Pulse" }).getAttribute("href")).toBe("/pulse");
    expect(screen.queryByText(/secret internal detail/)).toBeNull();
    expect(screen.getByText(/Reference: abc123/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(reset).toHaveBeenCalledTimes(1);
  });

  it("reloads from the Reload button", () => {
    const reload = vi.fn();
    Object.defineProperty(window, "location", {
      configurable: true,
      value: { ...window.location, reload },
    });
    render(<RouteError error={new Error("boom")} reset={() => undefined} />);
    fireEvent.click(screen.getByRole("button", { name: /Reload/ }));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("the root boundary still renders a usable document", () => {
    const element = GlobalError({ error: new Error("root"), reset: () => undefined });
    expect(element.type).toBe("html");
    expect(element.props.lang).toBe("en");
    const body = element.props.children;
    expect(body.type).toBe("body");
    expect(body.props.children).toBeTruthy();
  });
});
