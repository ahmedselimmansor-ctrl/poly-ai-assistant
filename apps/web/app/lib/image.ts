// Client-side image downscale/re-encode, shared by every composer that lets a
// user attach a raw image as model input (chat vision attachments, deck
// reference images, …). Extracted from page.tsx so a second call site
// (PresentationStudio) doesn't hand-retype canvas/base64 logic.

// Downscale + re-encode an image File entirely client-side before it becomes
// vision input: cap the long edge at ~1536px and re-encode as JPEG (q≈0.85),
// which keeps payloads small without hurting legibility for the model. PNGs are
// kept as PNG when they may carry transparency (re-encoding to JPEG would put a
// black/white box behind transparent regions); GIFs are kept as-is (the canvas
// path would flatten an animation to its first frame and lose the format). On
// any decode/canvas failure we fall back to the raw file bytes so the image is
// still sent. Returns the raw base64 `data` (no data-URL prefix), the `mime`,
// and a thumbnail object-URL for the chip preview.
export async function downscaleImage(
  file: File,
): Promise<{ mime: string; data: string; previewUrl: string }> {
  const MAX_EDGE = 1536;
  const previewUrl = URL.createObjectURL(file);
  // Read the raw bytes once so we always have a base64 fallback.
  const rawB64 = await fileToBase64(file);
  // GIFs (often animated) bypass the canvas — keep the original format/bytes.
  if (file.type === "image/gif") {
    return { mime: "image/gif", data: rawB64, previewUrl };
  }
  try {
    const img = await loadImage(previewUrl);
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    if (!w || !h) return { mime: file.type || "image/png", data: rawB64, previewUrl };
    const scale = Math.min(1, MAX_EDGE / Math.max(w, h));
    // Already small enough AND a format we'd keep verbatim → send raw bytes.
    if (scale >= 1 && (file.type === "image/jpeg" || file.type === "image/png")) {
      return { mime: file.type, data: rawB64, previewUrl };
    }
    const cw = Math.max(1, Math.round(w * scale));
    const ch = Math.max(1, Math.round(h * scale));
    const canvas = document.createElement("canvas");
    canvas.width = cw;
    canvas.height = ch;
    const ctx = canvas.getContext("2d");
    if (!ctx) return { mime: file.type || "image/png", data: rawB64, previewUrl };
    ctx.drawImage(img, 0, 0, cw, ch);
    // Keep PNG (preserves transparency); everything else → JPEG to shrink it.
    const keepPng = file.type === "image/png";
    const outMime = keepPng ? "image/png" : "image/jpeg";
    const dataUrl = keepPng
      ? canvas.toDataURL("image/png")
      : canvas.toDataURL("image/jpeg", 0.85);
    const comma = dataUrl.indexOf(",");
    const data = comma >= 0 ? dataUrl.slice(comma + 1) : rawB64;
    return { mime: outMime, data, previewUrl };
  } catch {
    // Decode/canvas failure → fall back to the original bytes (still sent).
    return { mime: file.type || "image/png", data: rawB64, previewUrl };
  }
}

// Read a File's bytes as RAW base64 (strips the "data:…;base64," prefix the
// FileReader produces). Used as the verbatim/fallback path in downscaleImage.
function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => {
      const res = String(fr.result || "");
      const comma = res.indexOf(",");
      resolve(comma >= 0 ? res.slice(comma + 1) : res);
    };
    fr.onerror = () => reject(fr.error || new Error("read failed"));
    fr.readAsDataURL(file);
  });
}

// Decode an object-URL into an HTMLImageElement (so we can draw it to a canvas).
function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("image decode failed"));
    img.src = src;
  });
}
