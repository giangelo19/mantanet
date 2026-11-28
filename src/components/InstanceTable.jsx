import { classColor, classLabel } from "../data/classes.js";
import { score, boxLabel } from "../lib/format.js";

/** Detections only. `width`/`height` are the frame's NATIVE pixel size. */
export default function InstanceTable({ instances, hot, onHot, width, height }) {
  return (
    <table className="data">
      <thead>
        <tr>
          <th scope="col">Class</th>
          <th scope="col" className="n">Score</th>
          <th scope="col" className="n">Box x, y, w, h</th>
        </tr>
      </thead>
      <tbody>
        {instances.map((inst) => (
          <tr
            key={inst._i}
            className={inst._i === hot ? "hot" : undefined}
            tabIndex={0}
            onMouseEnter={() => onHot(inst._i)}
            onMouseLeave={() => onHot(null)}
            onFocus={() => onHot(inst._i)}
            onBlur={() => onHot(null)}
          >
            <td>
              <span className="sw" style={{ background: classColor(inst.cls) }} />
              {classLabel(inst.cls)}
            </td>
            <td className="n">{score(inst.conf)}</td>
            <td className="n">{boxLabel(inst.box, width, height)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
