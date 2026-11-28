export default function Slider({ id, label, value, min, max, step, onChange, format = String }) {
  return (
    <div className="field">
      <label htmlFor={id}>
        {label}
        <span className="val">{format(value)}</span>
      </label>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(parseFloat(e.target.value))}
      />
    </div>
  );
}
