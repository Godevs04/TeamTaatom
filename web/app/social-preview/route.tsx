import { ImageResponse } from "next/og";

export const dynamic = "force-static";

export function GET() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          padding: "80px",
          background: "linear-gradient(120deg, #075985 0%, #4338ca 50%, #047857 100%)",
          color: "#ffffff",
        }}
      >
        <div style={{ display: "flex", fontSize: 42, fontWeight: 700, marginBottom: 36 }}>
          Taatom
        </div>
        <div style={{ display: "flex", fontSize: 82, fontWeight: 700, lineHeight: 1.1 }}>
          Every trip, kept as a story.
        </div>
        <div style={{ display: "flex", fontSize: 32, marginTop: 36 }}>
          Travel journals with photos, places, and music
        </div>
      </div>
    ),
    { width: 1200, height: 630 }
  );
}
