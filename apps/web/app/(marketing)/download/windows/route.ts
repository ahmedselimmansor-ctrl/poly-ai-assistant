import { NextResponse } from "next/server";
import { DESKTOP_STREAM_PATH } from "../../../lib/desktop";

// GET /download/windows → 302 to the backend stream (same-origin, via the
// /api/backend proxy). We emit a RELATIVE Location and build the Response by
// hand: NextResponse.redirect() requires an absolute URL, but inside the pod
// req.url is the internal origin (http://0.0.0.0:3000), so an absolute redirect
// leaks that unreachable address to the browser. A relative Location is
// resolved by the browser against the public address-bar URL
// (https://polyaiassistant.com/download/windows) → …/api/backend/api/desktop/windows.
//
// A 302 (not 301) + no-store keeps it uncached so a release can re-point
// instantly. This is the stable, brand-domain download link we put on the page,
// in the account menu, and in the app's update notification.
export const dynamic = "force-dynamic";

export function GET() {
  return new NextResponse(null, {
    status: 302,
    headers: { Location: DESKTOP_STREAM_PATH, "Cache-Control": "no-store" },
  });
}
