import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { getDashboard } from "@/server/services/stats.service";
import { RatingRing } from "@/components/rating-ring";
import { StartQuiz } from "@/components/start-quiz";
import { Button } from "@/components/ui/button";
import { RatingLineChart, SubjectBarChart } from "@/components/charts/charts";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";
import {
  ArrowDownRight,
  ArrowUpRight,
  CheckCircle2,
  Flame,
  Gauge,
  GraduationCap,
  Snowflake,
  Sparkles,
  Target,
} from "lucide-react";

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="glass rounded-2xl p-5">
      <p className="text-xs uppercase tracking-wider text-muted-foreground">{label}</p>
      <p className="mt-2 font-display text-3xl font-bold tabular-nums">{value}</p>
      {sub && <p className="mt-1 text-xs text-muted-foreground">{sub}</p>}
    </div>
  );
}

export default async function DashboardPage() {
  const session = await auth();
  if (!session?.user) redirect("/login");
  const userId = (session.user as { id: string }).id;
  const d = await getDashboard(userId);

  // First-time / intro flow.
  if (!d.user.introDone) {
    return (
      <div className="mx-auto max-w-2xl animate-fade-up py-10">
        <Card>
          <CardHeader>
            <Badge className="w-fit">
              <Sparkles className="size-3" /> Introductory Assessment
            </Badge>
            <CardTitle className="mt-2 text-3xl">Let&apos;s find your level.</CardTitle>
            <CardDescription className="text-base">
              A mixed-difficulty quiz spanning DBMS, OS, Networks, OOP, System Design,
              Software Engineering and Web. Your result sets your starting rating.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex items-center gap-4">
            <StartQuiz kind="intro" />
            <span className="font-mono text-sm text-muted-foreground">
              starts at {d.user.rating}
            </span>
          </CardContent>
        </Card>
      </div>
    );
  }

  const calibrationPct = Math.min(100, (d.user.quizCount / d.calibrationTarget) * 100);

  return (
    <div className="space-y-6">
      {/* Hero row */}
      <div className="grid gap-6 lg:grid-cols-[280px_1fr]">
        <Card className="animate-fade-up flex flex-col items-center justify-center gap-4 py-8">
          <RatingRing rating={d.user.rating} />
          <Badge variant={d.user.status === "ESTABLISHED" ? "success" : "warning"}>
            {d.user.status === "ESTABLISHED" ? (
              <CheckCircle2 className="size-3" />
            ) : (
              <Gauge className="size-3" />
            )}
            {d.user.status}
          </Badge>
          <div className="w-full px-6">
            <div className="mb-1 flex justify-between text-xs text-muted-foreground">
              <span>Calibration</span>
              <span className="font-mono">
                {d.user.quizCount}/{d.calibrationTarget}
              </span>
            </div>
            <Progress value={calibrationPct} />
            <p className="mt-2 text-center text-xs text-muted-foreground">
              confidence {Math.round(d.confidence * 100)}%
            </p>
          </div>
        </Card>

        <div className="flex flex-col justify-between gap-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h1 className="font-display text-2xl font-bold">
                Welcome back, {d.user.name.split(" ")[0]}.
              </h1>
              <p className="text-muted-foreground">
                Keep climbing — each quiz adapts to your weak topics.
              </p>
            </div>
            <div className="flex items-center gap-3">
              <Button size="lg" variant="outline" asChild>
                <Link href="/practice">
                  <GraduationCap className="size-4" /> Practice
                </Link>
              </Button>
              <StartQuiz kind="adaptive" />
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <Stat label="Accuracy" value={`${d.accuracy}%`} sub={`${d.totalSolved}/${d.totalAttempts} correct`} />
            <Stat label="Solved" value={String(d.totalSolved)} sub="lifetime correct" />
            <Stat label="Avg difficulty" value={String(d.avgDifficulty)} sub="of solved questions" />
          </div>
        </div>
      </div>

      {/* Charts */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="animate-fade-up">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <ArrowUpRight className="size-4 text-primary" /> Rating history
            </CardTitle>
          </CardHeader>
          <CardContent>
            {d.ratingHistory.length > 1 ? (
              <RatingLineChart data={d.ratingHistory} />
            ) : (
              <p className="py-10 text-center text-sm text-muted-foreground">
                Complete more quizzes to see your trajectory.
              </p>
            )}
          </CardContent>
        </Card>

        <Card className="animate-fade-up">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Target className="size-4 text-primary" /> Subject performance
            </CardTitle>
          </CardHeader>
          <CardContent>
            {d.subjectPerformance.length ? (
              <SubjectBarChart data={d.subjectPerformance} />
            ) : (
              <p className="py-10 text-center text-sm text-muted-foreground">No data yet.</p>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Topics + recent */}
      <div className="grid gap-6 lg:grid-cols-3">
        <TopicList title="Weak topics" icon={<Snowflake className="size-4 text-sky-400" />} topics={d.weakTopics} tone="weak" />
        <TopicList title="Strong topics" icon={<Flame className="size-4 text-warning" />} topics={d.strongTopics} tone="strong" />

        <Card className="animate-fade-up">
          <CardHeader>
            <CardTitle>Recent quizzes</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {d.recentQuizzes.length === 0 && (
              <p className="text-sm text-muted-foreground">No quizzes yet.</p>
            )}
            {d.recentQuizzes.map((q) => {
              const isPractice = q.type === "PRACTICE";
              const delta = (q.ratingAfter ?? 0) - (q.ratingBefore ?? 0);
              const up = delta >= 0;
              return (
                <div
                  key={q.id}
                  className="flex items-center justify-between rounded-lg border border-border/60 bg-secondary/30 px-3 py-2"
                >
                  <div className="flex items-center gap-2">
                    <Badge variant="muted">{q.type}</Badge>
                    <span className="font-mono text-sm text-muted-foreground">
                      {q.questions} Q
                    </span>
                  </div>
                  {isPractice ? (
                    <span className="font-mono text-sm text-muted-foreground">practice</span>
                  ) : (
                    <span
                      className={cn(
                        "flex items-center gap-1 font-mono text-sm font-medium",
                        up ? "text-success" : "text-destructive",
                      )}
                    >
                      {up ? <ArrowUpRight className="size-3" /> : <ArrowDownRight className="size-3" />}
                      {up ? "+" : ""}
                      {delta}
                    </span>
                  )}
                </div>
              );
            })}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function TopicList({
  title,
  icon,
  topics,
  tone,
}: {
  title: string;
  icon: React.ReactNode;
  topics: { topic: string; subject: string; accuracy: number }[];
  tone: "weak" | "strong";
}) {
  return (
    <Card className="animate-fade-up">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          {icon} {title}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-2">
        {topics.length === 0 && (
          <p className="text-sm text-muted-foreground">Not enough data yet.</p>
        )}
        {topics.map((t) => (
          <div key={`${t.subject}-${t.topic}`} className="space-y-1">
            <div className="flex items-center justify-between text-sm">
              <span className="truncate">{t.topic}</span>
              <span
                className={cn(
                  "font-mono text-xs",
                  tone === "strong" ? "text-success" : "text-sky-400",
                )}
              >
                {t.accuracy}%
              </span>
            </div>
            <Progress value={t.accuracy} />
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
