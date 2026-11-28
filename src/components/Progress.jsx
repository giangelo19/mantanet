/**
 * Determinate progress. Scales on the X axis rather than animating `width`, which the
 * browser cannot composite and which stutters on weak devices.
 */
export default function Progress({ value }) {
  const v = Math.min(100, Math.max(0, Number.isFinite(value) ? value : 0));
  return (
    <div
      className="progress"
      role="progressbar"
      aria-label="Progress"
      aria-valuenow={Math.round(v)}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <i style={{ transform: `scaleX(${v / 100})` }} />
    </div>
  );
}
