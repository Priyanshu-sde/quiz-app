import { getPlatformAnalytics } from "@/server/services/stats.service";
import { prisma } from "@/lib/prisma";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { DifficultyChart, RatingDistChart } from "@/components/charts/charts";

export const dynamic = "force-dynamic";

function KPI({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="glass rounded-2xl p-5">
      <p className="text-xs uppercase tracking-wider text-muted-foreground">{label}</p>
      <p className="mt-2 font-display text-3xl font-bold tabular-nums">{value}</p>
    </div>
  );
}

export default async function AdminOverview() {
  const a = await getPlatformAnalytics();
  const [pending, approved, jobs] = await Promise.all([
    prisma.question.count({ where: { status: "PENDING" } }),
    prisma.question.count({ where: { status: "APPROVED" } }),
    prisma.questionGenerationJob.findMany({
      orderBy: { createdAt: "desc" },
      take: 6,
    }),
  ]);

  return (
    <div className="space-y-6">
      <h1 className="font-display text-2xl font-bold">Platform analytics</h1>

      <div className="grid gap-4 sm:grid-cols-3 lg:grid-cols-4">
        <KPI label="Users" value={a.totals.users} />
        <KPI label="Questions" value={a.totals.questions} />
        <KPI label="Approved" value={approved} />
        <KPI label="Pending review" value={pending} />
        <KPI label="Subjects" value={a.totals.subjects} />
        <KPI label="Topics" value={a.totals.topics} />
        <KPI label="Served" value={a.totals.served} />
        <KPI label="Correct rate" value={`${a.correctRate}%`} />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Accuracy by difficulty</CardTitle>
          </CardHeader>
          <CardContent>
            {a.difficultyAccuracy.length ? (
              <DifficultyChart data={a.difficultyAccuracy} />
            ) : (
              <p className="py-10 text-center text-sm text-muted-foreground">No usage data yet.</p>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>User rating distribution</CardTitle>
          </CardHeader>
          <CardContent>
            {a.ratingDistribution.length ? (
              <RatingDistChart data={a.ratingDistribution} />
            ) : (
              <p className="py-10 text-center text-sm text-muted-foreground">No users yet.</p>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Recent generation jobs</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {jobs.length === 0 && <p className="text-sm text-muted-foreground">No jobs yet.</p>}
          {jobs.map((j) => (
            <div
              key={j.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/60 bg-secondary/30 px-3 py-2 text-sm"
            >
              <div className="flex items-center gap-2">
                <Badge variant="muted">{j.mode}</Badge>
                <span className="font-mono text-xs text-muted-foreground">
                  req {j.requested} · gen {j.generated} · dup {j.duplicates} · rej {j.rejected}
                </span>
              </div>
              <Badge
                variant={
                  j.status === "COMPLETED"
                    ? "success"
                    : j.status === "FAILED"
                      ? "destructive"
                      : "warning"
                }
              >
                {j.status}
              </Badge>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
