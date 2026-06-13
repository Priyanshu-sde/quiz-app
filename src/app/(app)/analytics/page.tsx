import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { getLearnerAnalytics } from "@/server/services/stats.service";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import {
  AccuracyTrendChart,
  ActivityBar,
  SubjectBarChart,
  SubjectRadar,
} from "@/components/charts/charts";
import { cn } from "@/lib/utils";
import {
  Activity,
  Clock,
  Crosshair,
  Gauge,
  Layers,
  Target,
  TrendingUp,
} from "lucide-react";

export const dynamic = "force-dynamic";

const BAND_STYLE: Record<string, { badge: "success" | "default" | "warning" | "destructive"; bar: string }> = {
  mastered: { badge: "success", bar: "text-success" },
  proficient: { badge: "default", bar: "text-primary" },
  learning: { badge: "warning", bar: "text-warning" },
  weak: { badge: "destructive", bar: "text-destructive" },
};

function KPI({
  icon: Icon,
  label,
  value,
  sub,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: string;
  sub?: string;
}) {
  return (
    <div className="glass rounded-2xl p-5">
      <div className="flex items-center gap-2 text-muted-foreground">
        <Icon className="size-4 text-primary" />
        <p className="text-xs uppercase tracking-wider">{label}</p>
      </div>
      <p className="mt-2 font-display text-3xl font-bold tabular-nums">{value}</p>
      {sub && <p className="mt-1 text-xs text-muted-foreground">{sub}</p>}
    </div>
  );
}

export default async function AnalyticsPage() {
  const session = await auth();
  if (!session?.user) redirect("/login");
  const userId = (session.user as { id: string }).id;
  const a = await getLearnerAnalytics(userId);

  if (a.summary.totalAttempts === 0) {
    return (
      <div className="mx-auto max-w-lg py-16 text-center">
        <Activity className="mx-auto size-10 text-primary" />
        <h1 className="mt-4 font-display text-2xl font-bold">No data yet</h1>
        <p className="mt-2 text-muted-foreground">
          Take a quiz and your subject- and topic-level analytics will appear here.
        </p>
        <Button asChild className="mt-6">
          <Link href="/dashboard">Go to dashboard</Link>
        </Button>
      </div>
    );
  }

  const radarData = a.subjectStats.map((s) => ({ subject: s.subject, accuracy: s.accuracy }));
  const focusTopics = a.topics.filter((t) => t.band === "weak" || t.band === "learning").slice(0, 6);
  const maxBand = Math.max(1, ...a.difficultyBands.map((b) => b.attempts));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold">Learning analytics</h1>
        <p className="text-muted-foreground">
          Where you&apos;re strong, where to focus, and how you&apos;re trending.
        </p>
      </div>

      {/* KPIs */}
      <div className="grid gap-4 sm:grid-cols-3 lg:grid-cols-6">
        <KPI icon={Gauge} label="Rating" value={String(a.user.rating)} sub={a.user.status} />
        <KPI icon={Target} label="Accuracy" value={`${a.summary.accuracy}%`} sub={`${a.summary.totalCorrect}/${a.summary.totalAttempts}`} />
        <KPI icon={TrendingUp} label="Solved" value={String(a.summary.totalCorrect)} sub="correct" />
        <KPI icon={Layers} label="Avg difficulty" value={String(a.summary.avgDifficulty)} sub="solved" />
        <KPI icon={Clock} label="Avg time" value={`${a.summary.avgSolveSec}s`} sub="per question" />
        <KPI icon={Crosshair} label="Topics" value={String(a.summary.topicsCovered)} sub="practised" />
      </div>

      {/* Trend + activity */}
      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <TrendingUp className="size-4 text-primary" /> Accuracy &amp; rating per quiz
            </CardTitle>
            <CardDescription>Lime = accuracy, violet = resulting rating.</CardDescription>
          </CardHeader>
          <CardContent>
            {a.accuracyTrend.length > 1 ? (
              <AccuracyTrendChart data={a.accuracyTrend} />
            ) : (
              <p className="py-12 text-center text-sm text-muted-foreground">
                Complete more quizzes to see the trend.
              </p>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Activity className="size-4 text-primary" /> Activity (14d)
            </CardTitle>
          </CardHeader>
          <CardContent>
            <ActivityBar data={a.activity} />
          </CardContent>
        </Card>
      </div>

      {/* Subject mastery */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Subject mastery</CardTitle>
            <CardDescription>Accuracy across subjects you&apos;ve practised.</CardDescription>
          </CardHeader>
          <CardContent>
            {radarData.length >= 3 ? (
              <SubjectRadar data={radarData} />
            ) : (
              <SubjectBarChart data={radarData} />
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Subject breakdown</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs uppercase tracking-wider text-muted-foreground">
                    <th className="pb-2 font-medium">Subject</th>
                    <th className="pb-2 text-right font-medium">Acc</th>
                    <th className="pb-2 text-right font-medium">Qs</th>
                    <th className="pb-2 text-right font-medium">Diff</th>
                    <th className="pb-2 text-right font-medium">Time</th>
                  </tr>
                </thead>
                <tbody>
                  {a.subjectStats.map((s) => (
                    <tr key={s.subject} className="border-t border-border/50">
                      <td className="py-2 pr-2">
                        <div className="font-medium">{s.subject}</div>
                        <Progress value={s.accuracy} className="mt-1 h-1.5 w-28" />
                      </td>
                      <td className="py-2 text-right font-mono">{s.accuracy}%</td>
                      <td className="py-2 text-right font-mono text-muted-foreground">{s.attempts}</td>
                      <td className="py-2 text-right font-mono text-muted-foreground">{s.avgDifficulty}</td>
                      <td className="py-2 text-right font-mono text-muted-foreground">
                        {s.avgSolveMs ? `${Math.round(s.avgSolveMs / 100) / 10}s` : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Focus + difficulty */}
      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Crosshair className="size-4 text-warning" /> Focus areas
            </CardTitle>
            <CardDescription>Weakest topics — practising these moves your rating most.</CardDescription>
          </CardHeader>
          <CardContent>
            {focusTopics.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">
                No weak topics — nice work. Keep going to surface harder ones.
              </p>
            ) : (
              <div className="grid gap-2 sm:grid-cols-2">
                {focusTopics.map((t) => {
                  const st = BAND_STYLE[t.band];
                  return (
                    <div
                      key={`${t.subject}-${t.topic}`}
                      className="rounded-xl border border-border/60 bg-secondary/20 p-3"
                    >
                      <div className="flex items-center justify-between">
                        <span className="truncate text-sm font-medium">{t.topic}</span>
                        <span className={cn("font-mono text-xs", st.bar)}>{t.accuracy}%</span>
                      </div>
                      <div className="mt-0.5 flex items-center justify-between text-[11px] text-muted-foreground">
                        <span>{t.subject}</span>
                        <span>
                          {t.seen} seen · freq {t.frequency}
                        </span>
                      </div>
                      <Progress value={t.accuracy} className="mt-2 h-1.5" />
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Accuracy by difficulty</CardTitle>
            <CardDescription>How you do as questions get harder.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 pt-2">
            {a.difficultyBands.map((b) => (
              <div key={b.band}>
                <div className="mb-1 flex justify-between text-xs">
                  <span className="font-mono text-muted-foreground">{b.band}</span>
                  <span className="font-mono">
                    {b.accuracy}% · {b.attempts}
                  </span>
                </div>
                <Progress value={b.accuracy} />
                <div className="mt-0.5 h-1 w-full">
                  <div
                    className="h-1 rounded-full bg-border"
                    style={{ width: `${(b.attempts / maxBand) * 100}%` }}
                  />
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>

      {/* Full topic table */}
      <Card>
        <CardHeader>
          <CardTitle>All topics</CardTitle>
          <CardDescription>Per-topic mastery, sorted weakest first.</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs uppercase tracking-wider text-muted-foreground">
                  <th className="pb-2 font-medium">Topic</th>
                  <th className="pb-2 font-medium">Subject</th>
                  <th className="pb-2 font-medium">Mastery</th>
                  <th className="pb-2 text-right font-medium">Accuracy</th>
                  <th className="pb-2 text-right font-medium">Seen</th>
                  <th className="pb-2 text-right font-medium">Last</th>
                </tr>
              </thead>
              <tbody>
                {a.topics.map((t) => {
                  const st = BAND_STYLE[t.band];
                  return (
                    <tr key={`${t.subject}-${t.topic}`} className="border-t border-border/50">
                      <td className="py-2 pr-2 font-medium">{t.topic}</td>
                      <td className="py-2 pr-2 text-muted-foreground">{t.subject}</td>
                      <td className="py-2 pr-2">
                        <Badge variant={st.badge}>{t.band}</Badge>
                      </td>
                      <td className="py-2 text-right">
                        <div className="flex items-center justify-end gap-2">
                          <Progress value={t.accuracy} className="h-1.5 w-20" />
                          <span className="font-mono text-xs">{t.accuracy}%</span>
                        </div>
                      </td>
                      <td className="py-2 text-right font-mono text-muted-foreground">{t.seen}</td>
                      <td className="py-2 text-right font-mono text-muted-foreground">
                        {t.daysSince === null ? "—" : t.daysSince === 0 ? "today" : `${t.daysSince}d`}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
