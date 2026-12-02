"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { routeTemplate } from "@/lib/perf/routes";
import { pickSample, shouldMeasure } from "@/lib/perf/policy";

type Metric = "ttfb" | "fcp" | "lcp" | "inp" | "cls" | "tap_post" | "tap_comment" | "tap_react" | "tap_rsvp" | "tap_tab";
type Connection = "wifi" | "4g" | "3g" | "2g" | "slow-2g" | "unknown";

interface Queued {
  routeTemplate: string;
  metric: Metric;
  value: number;
  connectionClass: Connection;
  buildId: string;
  coldStart?: boolean;
}

const SAMPLE_KEY = "konnekt_rum_sampled";
const LAST_SEND_KEY = "konnekt_rum_last_send";

function sampled(): boolean {
  try {
    const existing = sessionStorage.getItem(SAMPLE_KEY);
    if (existing) return existing === "1";
    const chosen = pickSample(Math.random()) ? "1" : "0";
    sessionStorage.setItem(SAMPLE_KEY, chosen);
    return chosen === "1";
  } catch {
    return false;
  }
}

function connectionClass(): Connection {
  const connection = (navigator as Navigator & {
    connection?: { type?: string; effectiveType?: string; saveData?: boolean };
  }).connection;
  if (!connection) return "unknown";
  if (connection.type === "wifi" || connection.type === "ethernet") return "wifi";
  const effective = connection.effectiveType;
  if (effective === "4g" || effective === "3g" || effective === "2g" || effective === "slow-2g") return effective;
  return "unknown";
}

function dataSaver(): boolean {
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  return Boolean(connection?.saveData);
}

function coldStart(navigation: PerformanceNavigationTiming | undefined): boolean | undefined {
  if (!navigation?.serverTiming?.length) return undefined;
  return navigation.serverTiming.some((entry) => /cold/i.test(entry.name));
}

export function RumReporter() {
  const pathname = usePathname();

  useEffect(() => {
    if (
      !shouldMeasure({
        sampled: sampled(),
        saveData: dataSaver(),
        online: navigator.onLine,
        hasBeacon: typeof navigator.sendBeacon === "function" && "PerformanceObserver" in window,
      })
    ) {
      return;
    }

    const queue: Queued[] = [];
    const template = routeTemplate(pathname);
    const buildId = process.env.NEXT_PUBLIC_BUILD_ID?.slice(0, 40) || "dev";
    const connection = connectionClass();
    const navigation = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
    const cold = coldStart(navigation);
    let lcp = 0;
    let inp = 0;
    let cls = 0;
    let clsValue = 0;
    let clsFirst = 0;
    let clsLast = 0;
    let lastSent = Number(sessionStorage.getItem(LAST_SEND_KEY) ?? 0);
    let pagehideSent = false;

    const push = (metric: Metric, value: number) => {
      if (!Number.isFinite(value) || value < 0 || value > 120_000) return;
      queue.push({
        routeTemplate: template,
        metric,
        value: Math.round(value * (metric === "cls" ? 1000 : 1)) / (metric === "cls" ? 1000 : 1),
        connectionClass: connection,
        buildId,
        ...(cold === undefined ? {} : { coldStart: cold }),
      });
    };

    if (navigation) {
      push("ttfb", navigation.responseStart - navigation.requestStart);
    }
    for (const paint of performance.getEntriesByType("paint")) {
      if (paint.name === "first-contentful-paint") push("fcp", paint.startTime);
    }

    const observers: PerformanceObserver[] = [];
    const observe = (type: string, callback: (entry: PerformanceEntry) => void) => {
      try {
        const observer = new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) callback(entry);
        });
        observer.observe({ type, buffered: true });
        observers.push(observer);
      } catch {
        // Older browsers may not support a type; the reporter stays inert.
      }
    };

    observe("largest-contentful-paint", (entry) => {
      lcp = entry.startTime;
    });
    observe("layout-shift", (entry) => {
      const shift = entry as PerformanceEntry & { value?: number; hadRecentInput?: boolean };
      if (shift.hadRecentInput) return;
      const now = entry.startTime;
      if (clsValue === 0 || now - clsLast > 1000 || now - clsFirst > 5000) {
        clsFirst = now;
        clsValue = 0;
      }
      clsLast = now;
      clsValue += shift.value ?? 0;
      cls = Math.max(cls, clsValue);
    });
    observe("event", (entry) => {
      const event = entry as PerformanceEntry & { interactionId?: number; duration?: number };
      if (event.interactionId && event.duration) inp = Math.max(inp, event.duration);
    });

    const flush = () => {
      if (pagehideSent) return;
      if (lcp > 0) push("lcp", lcp);
      if (inp > 0) push("inp", inp);
      if (cls > 0) push("cls", cls);
      if (queue.length === 0) return;
      if (Date.now() - lastSent < 60_000) return;
      if (!navigator.onLine) return;
      const batch = queue.splice(0, 20);
      if (batch.length === 0) return;
      lastSent = Date.now();
      try {
        sessionStorage.setItem(LAST_SEND_KEY, String(lastSent));
      } catch {
        // Private mode may refuse storage; still send the aggregate.
      }
      navigator.sendBeacon("/api/performance", new Blob([JSON.stringify({ events: batch })], { type: "application/json" }));
    };

    const onHidden = () => {
      if (document.visibilityState === "hidden") flush();
    };
    const onPageHide = () => {
      pagehideSent = false;
      flush();
      pagehideSent = true;
    };

    // Tap-to-visible: the first DOM mutation after a marked click is the
    // closest observable "result visible" signal. Only timing is kept.
    let tapStarted = 0;
    let tapMetric: Metric | null = null;
    let tapObserver: MutationObserver | null = null;
    const onClick = (event: MouseEvent) => {
      const target = event.target as Element | null;
      const marked = target?.closest?.("[data-rum-tap]") as HTMLElement | null;
      const kind = marked?.dataset.rumTap;
      if (!kind || !["post", "comment", "react", "rsvp", "tab"].includes(kind)) return;
      tapMetric = `tap_${kind}` as Metric;
      tapStarted = performance.now();
      tapObserver?.disconnect();
      const main = document.getElementById("main");
      if (!main) return;
      tapObserver = new MutationObserver(() => {
        if (tapMetric && tapStarted) push(tapMetric, performance.now() - tapStarted);
        tapMetric = null;
        tapStarted = 0;
        tapObserver?.disconnect();
      });
      tapObserver.observe(main, { childList: true, subtree: true, characterData: true });
      window.setTimeout(() => {
        tapObserver?.disconnect();
        tapMetric = null;
        tapStarted = 0;
      }, 5_000);
    };

    document.addEventListener("click", onClick, true);
    document.addEventListener("visibilitychange", onHidden);
    window.addEventListener("pagehide", onPageHide);

    return () => {
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("visibilitychange", onHidden);
      window.removeEventListener("pagehide", onPageHide);
      for (const observer of observers) observer.disconnect();
      tapObserver?.disconnect();
    };
  }, [pathname]);

  return null;
}
