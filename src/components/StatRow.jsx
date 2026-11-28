import Tile from "./Tile.jsx";

/**
 * A grid of stat tiles.
 *
 * `cols` picks the grid class (2, 3 or 4). It defaults to the item count when that is a
 * supported width, so four tiles lay out as four columns instead of wrapping 3 + 1.
 */
export default function StatRow({ items, cols }) {
  const width = cols ?? ([2, 3, 4].includes(items.length) ? items.length : 3);
  return (
    <div className={`cols c${width}`}>
      {items.map((it) => (
        <Tile key={it.label} {...it} />
      ))}
    </div>
  );
}
