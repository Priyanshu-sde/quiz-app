"use client";

import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

const LIME = "hsl(75 90% 64%)";
const VIOLET = "hsl(265 90% 70%)";

const tooltipStyle = {
  background: "hsl(240 8% 9%)",
  border: "1px solid hsl(240 5% 18%)",
  borderRadius: 10,
  fontSize: 12,
  fontFamily: "var(--font-mono)",
};

export function RatingLineChart({
  data,
}: {
  data: { rating: number; at: string }[];
}) {
  const series = data.map((d, i) => ({ ...d, i: i + 1 }));
  return (
    <ResponsiveContainer width="100%" height={220}>
      <AreaChart data={series} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
        <defs>
          <linearGradient id="rg" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={LIME} stopOpacity={0.5} />
            <stop offset="100%" stopColor={LIME} stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid vertical={false} />
        <XAxis dataKey="i" tickLine={false} axisLine={false} />
        <YAxis tickLine={false} axisLine={false} domain={["auto", "auto"]} />
        <Tooltip contentStyle={tooltipStyle} labelFormatter={(l) => `Quiz ${l}`} />
        <Area
          type="monotone"
          dataKey="rating"
          stroke={LIME}
          strokeWidth={2}
          fill="url(#rg)"
          dot={{ r: 3, fill: LIME }}
        />
      </AreaChart>
    </ResponsiveContainer>
  );
}

export function SubjectBarChart({
  data,
}: {
  data: { subject: string; accuracy: number }[];
}) {
  return (
    <ResponsiveContainer width="100%" height={Math.max(160, data.length * 42)}>
      <BarChart data={data} layout="vertical" margin={{ left: 8, right: 16 }}>
        <CartesianGrid horizontal={false} />
        <XAxis type="number" domain={[0, 100]} tickLine={false} axisLine={false} unit="%" />
        <YAxis
          type="category"
          dataKey="subject"
          width={120}
          tickLine={false}
          axisLine={false}
        />
        <Tooltip contentStyle={tooltipStyle} cursor={{ fill: "hsl(240 5% 14%)" }} />
        <Bar dataKey="accuracy" radius={[0, 6, 6, 0]}>
          {data.map((d, i) => (
            <Cell
              key={i}
              fill={d.accuracy >= 60 ? LIME : d.accuracy >= 40 ? "hsl(38 92% 55%)" : "hsl(0 72% 56%)"}
            />
          ))}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

export function DifficultyChart({
  data,
}: {
  data: { difficulty: number; accuracy: number }[];
}) {
  return (
    <ResponsiveContainer width="100%" height={220}>
      <BarChart data={data} margin={{ top: 8, right: 8, left: -16 }}>
        <CartesianGrid vertical={false} />
        <XAxis dataKey="difficulty" tickLine={false} axisLine={false} />
        <YAxis tickLine={false} axisLine={false} domain={[0, 100]} unit="%" />
        <Tooltip contentStyle={tooltipStyle} cursor={{ fill: "hsl(240 5% 14%)" }} />
        <Bar dataKey="accuracy" fill={LIME} radius={[6, 6, 0, 0]} />
      </BarChart>
    </ResponsiveContainer>
  );
}

export function SubjectRadar({
  data,
}: {
  data: { subject: string; accuracy: number }[];
}) {
  return (
    <ResponsiveContainer width="100%" height={280}>
      <RadarChart data={data} outerRadius="72%">
        <PolarGrid stroke="hsl(240 5% 18%)" />
        <PolarAngleAxis dataKey="subject" tick={{ fontSize: 11 }} />
        <PolarRadiusAxis domain={[0, 100]} tick={{ fontSize: 9 }} stroke="hsl(240 5% 24%)" />
        <Radar dataKey="accuracy" stroke={LIME} fill={LIME} fillOpacity={0.35} />
        <Tooltip contentStyle={tooltipStyle} />
      </RadarChart>
    </ResponsiveContainer>
  );
}

export function ActivityBar({ data }: { data: { day: string; count: number }[] }) {
  return (
    <ResponsiveContainer width="100%" height={180}>
      <BarChart data={data} margin={{ top: 8, right: 8, left: -24 }}>
        <CartesianGrid vertical={false} />
        <XAxis dataKey="day" tickLine={false} axisLine={false} interval={1} />
        <YAxis tickLine={false} axisLine={false} allowDecimals={false} />
        <Tooltip contentStyle={tooltipStyle} cursor={{ fill: "hsl(240 5% 14%)" }} />
        <Bar dataKey="count" radius={[4, 4, 0, 0]}>
          {data.map((d, i) => (
            <Cell key={i} fill={d.count > 0 ? LIME : "hsl(240 5% 18%)"} />
          ))}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

// Accuracy per quiz overlaid with the rating it produced (dual Y-axis).
export function AccuracyTrendChart({
  data,
}: {
  data: { index: number; accuracy: number; rating: number }[];
}) {
  return (
    <ResponsiveContainer width="100%" height={220}>
      <LineChart data={data} margin={{ top: 8, right: 8, left: -16 }}>
        <CartesianGrid vertical={false} />
        <XAxis dataKey="index" tickLine={false} axisLine={false} />
        <YAxis yAxisId="acc" domain={[0, 100]} tickLine={false} axisLine={false} unit="%" />
        <YAxis
          yAxisId="rating"
          orientation="right"
          domain={["auto", "auto"]}
          tickLine={false}
          axisLine={false}
        />
        <Tooltip contentStyle={tooltipStyle} labelFormatter={(l) => `Quiz ${l}`} />
        <Line
          yAxisId="acc"
          type="monotone"
          dataKey="accuracy"
          stroke={LIME}
          strokeWidth={2}
          dot={{ r: 2.5, fill: LIME }}
          name="Accuracy %"
        />
        <Line
          yAxisId="rating"
          type="monotone"
          dataKey="rating"
          stroke={VIOLET}
          strokeWidth={2}
          dot={{ r: 2.5, fill: VIOLET }}
          name="Rating"
        />
      </LineChart>
    </ResponsiveContainer>
  );
}

export function RatingDistChart({
  data,
}: {
  data: { bin: number; count: number }[];
}) {
  return (
    <ResponsiveContainer width="100%" height={220}>
      <BarChart data={data} margin={{ top: 8, right: 8, left: -16 }}>
        <CartesianGrid vertical={false} />
        <XAxis dataKey="bin" tickLine={false} axisLine={false} />
        <YAxis tickLine={false} axisLine={false} allowDecimals={false} />
        <Tooltip contentStyle={tooltipStyle} cursor={{ fill: "hsl(240 5% 14%)" }} />
        <Bar dataKey="count" fill="hsl(265 90% 70%)" radius={[6, 6, 0, 0]} />
      </BarChart>
    </ResponsiveContainer>
  );
}
