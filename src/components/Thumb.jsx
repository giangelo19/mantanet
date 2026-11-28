import { useEffect, useRef } from "react";
import { MODEL_CANVAS, frameAspect } from "../data/frames.js";
import { drawScene } from "../lib/canvas/scene.js";
import { drawImageLetterboxed } from "../lib/canvas/overlay.js";
import { useFrameImage } from "../lib/useFrameImage.js";

/**
 * One frame in the photo chooser's grid of demo frames.
 *
 * Draws the frame's photograph when it has one (real exported frames), otherwise the
 * procedural fallback scene. No overlay here — the chooser shows inputs, and
 * boxes at thumbnail size are illegible.
 */
export default function Thumb({ frame, active, onPick }) {
  const ref = useRef(null);
  const img = useFrameImage(frame);
  const key = JSON.stringify([frame.seed, frame.bg, frame.width, frame.height, frame.instances]);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas && canvas.getContext("2d");
    if (!ctx) return;
    // Native frame size, not the model canvas.
    const W = frame.width || MODEL_CANVAS.width;
    const H = frame.height || MODEL_CANVAS.height;
    canvas.width = W;
    canvas.height = H;
    if (img) {
      drawImageLetterboxed(ctx, W, H, img);
    } else {
      drawScene(ctx, W, H, frame);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on primitives, see above
  }, [key, img]);

  return (
    <button
      type="button"
      className="thumb"
      aria-pressed={active}
      aria-label={`${frame.id}, ${frame.scene}`}
      onClick={() => onPick(frame.id)}
    >
      <canvas ref={ref} aria-hidden="true" style={{ aspectRatio: frameAspect(frame) }} />
      <div className="t-cap">{`${frame.id} \u00b7 ${frame.scene}`}</div>
    </button>
  );
}
