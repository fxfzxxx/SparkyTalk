const TICKS = 45;

/** Half-circle of ticks, filled up to the percentage. */
export function Gauge({ percent, label }: { percent: number; label: string }) {
  return (
    <div className="gauge" role="img" aria-label={`${label} ${percent}%`}>
      <svg viewBox="0 0 200 106" aria-hidden>
        {Array.from({ length: TICKS }, (_, i) => (
          <line
            key={i}
            x1="6"
            x2="24"
            y1="102"
            y2="102"
            transform={`rotate(${(i / (TICKS - 1)) * 180} 100 102)`}
            className={i < Math.round((percent / 100) * TICKS) ? "on" : undefined}
          />
        ))}
      </svg>
      <p aria-hidden>
        <b>
          {percent}
          <small>%</small>
        </b>
        {label}
      </p>
    </div>
  );
}
