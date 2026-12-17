import { ImageResponse } from "next/og";

// Twitter card — standalone (not a re-export) so Next can statically detect
// `runtime = "edge"` from a string literal. Re-exporting the field left the
// route on the Node runtime, where @vercel/og threw "Invalid URL" at build.
// Same branded art as the Open Graph card.
export const runtime = "edge";

export const alt = "Poly AI Assistant: AI assistant in English and Arabic";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function Image() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          alignItems: "flex-start",
          justifyContent: "center",
          backgroundColor: "#0a0a0c",
          padding: "96px",
          fontFamily:
            "system-ui, -apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif",
        }}
      >
        <div
          style={{
            fontSize: 100,
            fontWeight: 800,
            letterSpacing: "-0.04em",
            color: "#ffffff",
            lineHeight: 1,
          }}
        >
          Poly AI Assistant
        </div>
        <div
          style={{
            marginTop: 32,
            fontSize: 40,
            fontWeight: 400,
            color: "#9aa0aa",
            lineHeight: 1.2,
          }}
        >
          Poly AI Assistant · chat · images · slides
        </div>
      </div>
    ),
    {
      ...size,
    },
  );
}
