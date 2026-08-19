import { NextResponse } from "next/server";
import { DESKTOP_VERSION, DESKTOP_DOWNLOAD_URL, DESKTOP_NOTES } from "../../../lib/desktop";

// GET /api/desktop/latest.json — the desktop app's update feed.
// main.js polls this ~6s after launch; if `version` is newer than the running
// build it shows a native "update available" toast that opens /download/windows.
// Small + edge-cacheable (5 min) — never a hot path.
export const dynamic = "force-dynamic";

export function GET() {
  return NextResponse.json(
    {
      version: DESKTOP_VERSION,
      url: DESKTOP_DOWNLOAD_URL,
      notes: DESKTOP_NOTES,
      platform: "win32",
    },
    { headers: { "Cache-Control": "public, max-age=300, s-maxage=300" } },
  );
}
