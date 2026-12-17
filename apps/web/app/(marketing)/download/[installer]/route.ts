import { NextResponse } from "next/server";
import { DESKTOP_STREAM_PATH } from "../../../lib/desktop";

// GET /download/Poly-AI-Assistant-Setup-<version>.exe → 302 to the backend installer
// stream.
//
// electron-updater resolves the `path:` in latest.yml (e.g.
// "Poly-AI-Assistant-Setup-1.0.0.exe") against the publish base
// https://polyaiassistant.com/download/, so it downloads
// https://polyaiassistant.com/download/Poly-AI-Assistant-Setup-<version>.exe. Nothing served
// that path before, so even with the feed fixed the updater 404'd on the
// binary. This dynamic segment maps any Poly-AI-Assistant-Setup-*.exe filename to the
// stream, so the artifact name can bump per release without a route rename.
//
// The filename is validated against a strict pattern so this never becomes an
// open redirector; anything else 404s. Relative Location (see
// download/windows/route.ts) resolves against the public host.
export const dynamic = "force-dynamic";

const INSTALLER_RE = /^Poly-AI-Assistant-Setup-[A-Za-z0-9._-]+\.exe$/;

export async function GET(
  _req: Request,
  ctx: { params: Promise<{ installer: string }> },
) {
  const { installer } = await ctx.params;
  if (!INSTALLER_RE.test(installer)) {
    return new NextResponse("Not found", { status: 404 });
  }
  return new NextResponse(null, {
    status: 302,
    headers: { Location: DESKTOP_STREAM_PATH, "Cache-Control": "no-store" },
  });
}
