import { classLabel } from "../data/classes.js";
import { score } from "../lib/format.js";

export default function TopKChart({ rows }) {
  const top = rows.length ? rows[0].conf : 0;
  return (
    <div className="bars">
      {rows.map((r, i) => (
        <div className="bar-row" key={`${r.cls}-${i}`}>
          <span className="lab">{classLabel(r.cls)}</span>
          <div className="bar-track">
            <i
              className={i === 0 ? "bar-fill first" : "bar-fill"}
              style={{ width: `${Math.max(2, top > 0 ? (r.conf / top) * 100 : 0)}%` }}
            />
          </div>
          <span className="num">{score(r.conf)}</span>
        </div>
      ))}
    </div>
  );
}
