"use client";

import { AlertTriangle, RefreshCw } from "lucide-react";

/**
 * The last boundary: a failure in the root layout still gets a usable HTML
 * document with a reload control. It must define its own html/body because the
 * layout did not render.
 */
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en">
      <body>
        <main
          style={{
            minHeight: "100vh",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            padding: "2rem",
            textAlign: "center",
            fontFamily: "system-ui, sans-serif",
            background: "#f7faf8",
            color: "#0c1411",
          }}
        >
          <span
            aria-hidden="true"
            style={{
              display: "flex",
              width: "3.5rem",
              height: "3.5rem",
              alignItems: "center",
              justifyContent: "center",
              borderRadius: "9999px",
              background: "#e8f0eb",
            }}
          >
            <AlertTriangle size={28} />
          </span>
          <h1 style={{ marginTop: "1rem", fontSize: "1.5rem" }}>Konnekt needs a reload</h1>
          <p style={{ marginTop: "0.5rem", maxWidth: "28rem", color: "#52605a" }}>
            Something failed before the app could start. Your account and data are safe.
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            style={{
              marginTop: "1.5rem",
              minHeight: "2.75rem",
              padding: "0 1rem",
              borderRadius: "0.75rem",
              border: 0,
              background: "#147a57",
              color: "#ffffff",
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            <RefreshCw size={16} aria-hidden="true" /> Reload
          </button>
          <button
            type="button"
            onClick={reset}
            style={{
              marginTop: "0.75rem",
              minHeight: "2.75rem",
              padding: "0 1rem",
              borderRadius: "0.75rem",
              border: "1px solid #c9d6ce",
              background: "transparent",
              color: "inherit",
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            Try again
          </button>
          {error.digest ? (
            <p style={{ marginTop: "1.25rem", fontSize: "0.75rem", color: "#728078" }}>
              Reference: {error.digest}
            </p>
          ) : null}
        </main>
      </body>
    </html>
  );
}
