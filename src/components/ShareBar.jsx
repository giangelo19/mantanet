import { classColor, classLabel } from "../data/classes.js";
import { organismShare } from "../data/frames.js";
import { pct } from "../lib/format.js";

/**
 * Share of the frame by predicted class. `semantic` is the frame's segmentation array
 * `[{ cls, share }]`; the background remainder is derived here. Renders nothing when empty.
 */
export default function ShareBar({ semantic }) {
  if (!Array.isArray(semantic) || semantic.length === 0) return null;
  const bg = Math.max(0, 100 - organismShare(semantic));
  return (
    <div>
      <div className="share" role="img" aria-label="Share of frame area by class">
        {semantic.map((s) => (
          <i key={s.cls} style={{ width: `${s.share}%`, background: classColor(s.cls) }} />
        ))}
        <i className="bg" style={{ width: `${bg}%` }} />
      </div>
      <div className="legend">
        {semantic.map((s) => (
          <div key={s.cls}>
            <span className="sw" style={{ background: classColor(s.cls) }} />
            {classLabel(s.cls)}
            <span className="lg-n">{pct(s.share)}</span>
          </div>
        ))}
        <div>
          <span className="sw bg" />
          Background
          <span className="lg-n">{pct(bg)}</span>
        </div>
      </div>
    </div>
  );
}
