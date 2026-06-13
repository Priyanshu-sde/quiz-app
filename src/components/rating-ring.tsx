import { ratingTier } from "@/lib/utils";
import { RATING } from "@/lib/rating/config";

// Pure SVG progress ring showing rating position toward Elite.
export function RatingRing({ rating, size = 168 }: { rating: number; size?: number }) {
  const stroke = 10;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const frac = Math.min(1, rating / RATING.ELITE);
  const tier = ratingTier(rating);

  return (
    <div className="relative grid place-items-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="hsl(var(--secondary))"
          strokeWidth={stroke}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="hsl(var(--primary))"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - frac)}
          style={{ transition: "stroke-dashoffset 0.8s cubic-bezier(0.16,1,0.3,1)" }}
        />
      </svg>
      <div className="absolute flex flex-col items-center">
        <span className="font-display text-4xl font-extrabold tabular-nums">{rating}</span>
        <span className={`text-xs font-medium ${tier.color}`}>{tier.label}</span>
      </div>
    </div>
  );
}
