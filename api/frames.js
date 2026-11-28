import { preflight, listFrames } from "./_lib/store.js";

/** GET /api/frames — the demo frames the console can request predictions for. */
export default function handler(req, res) {
  if (preflight(req, res, ["GET"])) return;

  res.setHeader("Cache-Control", "public, max-age=60, stale-while-revalidate=300");
  res.status(200).json({ ok: true, frames: listFrames() });
}
