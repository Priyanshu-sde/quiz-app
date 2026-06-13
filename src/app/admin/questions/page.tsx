import { prisma } from "@/lib/prisma";
import type { Prisma, QuestionStatus } from "@prisma/client";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  ApproveAllButton,
  RegradeQuestionsButton,
  ReviewButtons,
} from "@/components/admin/admin-actions";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

const STATUSES = ["ALL", "PENDING", "APPROVED", "REJECTED"] as const;
const LETTERS = ["A", "B", "C", "D"] as const;

export default async function QuestionsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const sp = await searchParams;
  const status = (sp.status ?? "PENDING") as (typeof STATUSES)[number];
  const subjectId = sp.subject ?? "";
  const q = sp.q ?? "";
  const minD = sp.minD ? Number(sp.minD) : undefined;
  const maxD = sp.maxD ? Number(sp.maxD) : undefined;

  const where: Prisma.QuestionWhereInput = {};
  if (status !== "ALL") where.status = status as QuestionStatus;
  if (subjectId) where.subjectId = subjectId;
  if (q) where.question = { contains: q, mode: "insensitive" };
  if (minD || maxD) where.difficulty = { gte: minD, lte: maxD };

  // Same filter, forced to PENDING — drives the "Approve all" affordance.
  const pendingWhere: Prisma.QuestionWhereInput = { ...where, status: "PENDING" };

  const [subjects, questions, count, pendingCount] = await Promise.all([
    prisma.subject.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
    prisma.question.findMany({
      where,
      orderBy: { generatedAt: "desc" },
      take: 50,
      include: {
        subject: { select: { name: true } },
        topic: { select: { name: true } },
      },
    }),
    prisma.question.count({ where }),
    prisma.question.count({ where: pendingWhere }),
  ]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-2xl font-bold">Question review</h1>
        <div className="flex items-center gap-3">
          <RegradeQuestionsButton
            subjectId={subjectId || undefined}
            scopeLabel={
              subjectId
                ? subjects.find((s) => s.id === subjectId)?.name ?? "this subject"
                : "questions in the bank"
            }
          />
          <ApproveAllButton
            filter={{
              subjectId: subjectId || undefined,
              q: q || undefined,
              minD,
              maxD,
            }}
            pendingCount={pendingCount}
          />
          <Badge variant="muted">{count} match</Badge>
        </div>
      </div>

      {/* Filters */}
      <form className="glass flex flex-wrap items-end gap-3 rounded-2xl p-4">
        <div className="flex rounded-lg border border-border p-1">
          {STATUSES.map((s) => (
            <button
              key={s}
              name="status"
              value={s}
              className={cn(
                "rounded-md px-3 py-1 text-xs transition-colors",
                status === s ? "bg-primary text-primary-foreground" : "text-muted-foreground",
              )}
            >
              {s}
            </button>
          ))}
        </div>
        <select
          name="subject"
          defaultValue={subjectId}
          className="h-10 rounded-lg border border-input bg-secondary/40 px-3 text-sm"
        >
          <option value="">All subjects</option>
          {subjects.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
        <Input name="minD" type="number" placeholder="min diff" defaultValue={sp.minD} className="w-28" />
        <Input name="maxD" type="number" placeholder="max diff" defaultValue={sp.maxD} className="w-28" />
        <Input name="q" placeholder="search text" defaultValue={q} className="w-48" />
        <Button type="submit" variant="secondary">
          Filter
        </Button>
      </form>

      <div className="space-y-3">
        {questions.length === 0 && (
          <p className="text-sm text-muted-foreground">No questions match these filters.</p>
        )}
        {questions.map((qq) => (
          <Card key={qq.id}>
            <CardContent className="space-y-3 p-5">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="muted">{qq.subject.name}</Badge>
                <Badge variant="muted">{qq.topic.name}</Badge>
                <Badge>diff {qq.difficulty}</Badge>
                <Badge variant="muted">freq {qq.frequencyScore}</Badge>
                <Badge
                  variant={
                    qq.status === "APPROVED"
                      ? "success"
                      : qq.status === "REJECTED"
                        ? "destructive"
                        : "warning"
                  }
                >
                  {qq.status}
                </Badge>
                <span className="ml-auto font-mono text-[10px] text-muted-foreground">
                  {qq.generatedAt.toISOString().slice(0, 10)}
                </span>
              </div>

              <p className="font-medium">{qq.question}</p>

              <div className="grid gap-1.5 sm:grid-cols-2">
                {LETTERS.map((L) => {
                  const text = qq[`option${L}` as keyof typeof qq] as string;
                  const correct = qq.correctAnswer === L;
                  return (
                    <div
                      key={L}
                      className={cn(
                        "rounded-lg border px-3 py-2 text-sm",
                        correct
                          ? "border-success/40 bg-success/10 text-success"
                          : "border-border/50 bg-secondary/20 text-muted-foreground",
                      )}
                    >
                      <span className="font-mono font-semibold">{L}.</span> {text}
                    </div>
                  );
                })}
              </div>

              <p className="text-sm text-muted-foreground">
                <span className="font-medium text-foreground">Why:</span> {qq.explanation}
              </p>

              <div className="flex items-center justify-between">
                <div className="flex flex-wrap gap-1">
                  {qq.tags.map((t) => (
                    <span key={t} className="font-mono text-[10px] text-muted-foreground">
                      #{t}
                    </span>
                  ))}
                </div>
                {qq.status === "PENDING" && <ReviewButtons questionId={qq.id} />}
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
