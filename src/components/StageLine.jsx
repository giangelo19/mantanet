import { Fragment } from "react";
import Icon from "./Icon.jsx";

export default function StageLine({ stages, current, complete }) {
  const at = stages.findIndex((s) => s.key === current);
  return (
    <div className="stageline">
      {stages.map((s, i) => {
        const state = complete || (at >= 0 && i < at) ? "done" : i === at ? "now" : undefined;
        return (
          <Fragment key={s.key}>
            <span className={state}>{s.label}</span>
            {i < stages.length - 1 ? (
              <span className="sep">
                <Icon name="chevron-right" size={12} />
              </span>
            ) : null}
          </Fragment>
        );
      })}
    </div>
  );
}
