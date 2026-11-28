import Todo from "./Todo.jsx";

/**
 * A stat tile: a label, one figure and a line of context. Nothing else — no sparkline,
 * no mini bar, no icon. Those read as decoration on a card whose whole job is the number.
 *
 * `lead` marks the one or two figures a section is actually about, which get a larger
 * figure so a row of tiles has a rhythm instead of reading as four identical cards.
 */
export default function Tile({ label, value, unit, sub, todo, lead }) {
  const shown = (
    <>
      {value}
      {unit ? ` ${unit}` : ""}
    </>
  );
  return (
    <div className={lead ? "tile lead-stat" : "tile"}>
      <div className="k">{label}</div>
      <div className="v">{todo ? <Todo>{shown}</Todo> : shown}</div>
      {sub ? <div className="s">{sub}</div> : null}
    </div>
  );
}
