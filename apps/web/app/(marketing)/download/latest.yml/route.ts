import { NextResponse } from "next/server";
import { DESKTOP_FEED_PATH } from "../../../lib/desktop";

// GET /download/latest.yml → 302 to the backend feed stream (same-origin, via
// the /api/backend proxy).
//
// electron-updater's generic provider is configured with publish url
// https://polyaiassistant.com/download/, so on every update check it fetches
// https://polyaiassistant.com/download/latest.yml. Nothing served that path before,
// so background auto-update 404'd forever; this route wires it to the backend
// feed (which streams electron-builder's generated latest.yml out of the
// private installer bucket).
//
// As in download/windows/route.ts we emit a RELATIVE Location and build the
// Response by hand: inside the pod req.url is the internal origin, so an
// absolute redirect would leak that unreachable address. A relative Location is
// resolved by the client against the public URL (https://polyaiassistant.com/download/
// latest.yml) → …/api/backend/api/desktop/latest.yml. no-store so a fresh
// release's feed is never served stale.
export const dynamic = "force-dynamic";

export function GET() {
  return new NextResponse(null, {
    status: 302,
    headers: { Location: DESKTOP_FEED_PATH, "Cache-Control": "no-store" },
  });
}
