export default function Seg({ options, value, onChange, label }) {
  return (
    <div role="group" aria-label={label}>
      <div className="seg">
        {options.map((opt) => (
          <button
            key={opt.value}
            type="button"
            aria-pressed={opt.value === value}
            onClick={() => onChange(opt.value)}
          >
            {opt.label}
          </button>
        ))}
      </div>
    </div>
  );
}
