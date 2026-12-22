import { ImageResponse } from "next/og";

export const runtime = "nodejs";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const alt = "Konnekt — Your university, socially connected";

export default function OpengraphImage() {
  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        background: "#ffffff",
        color: "#12141a",
        padding: "72px",
        fontFamily: "sans-serif",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 18,
          fontSize: 34,
          fontWeight: 800,
        }}
      >
        <span
          style={{
            display: "flex",
            width: 52,
            height: 52,
            borderRadius: 14,
            background: "#147A57",
          }}
        />
        Konnekt
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 22 }}>
        <div
          style={{
            display: "flex",
            fontSize: 76,
            fontWeight: 800,
            lineHeight: 1.05,
            letterSpacing: -2,
          }}
        >
          Your university, socially connected.
        </div>
        <div style={{ display: "flex", fontSize: 32, color: "#5b6270" }}>
          Verified students only. Meet your department and campus life.
        </div>
      </div>
      <div style={{ display: "flex", fontSize: 24, color: "#5b6270" }}>
        Built for Nigerian campuses
      </div>
    </div>,
    size,
  );
}
