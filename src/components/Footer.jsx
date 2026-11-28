import { DATASET, THESIS } from "../data/model.js";

export default function Footer() {
  return (
    <footer className="foot">
      <div className="wrap">
        MantaNet · {THESIS.course} undergraduate thesis by {THESIS.author} · UP Tacloban College · Frames
        © {DATASET.credit}
      </div>
    </footer>
  );
}
