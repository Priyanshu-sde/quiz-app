import { prisma } from "@/lib/prisma";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { ReorgReview, type ProposalView } from "@/components/admin/reorg-review";
import { TopicRow, type SubjectWithTopics } from "@/components/admin/topic-row";

export const dynamic = "force-dynamic";

export default async function TopicsPage() {
  const [subjects, reorgJob] = await Promise.all([
    prisma.subject.findMany({
      orderBy: { name: "asc" },
      include: {
        topics: {
          orderBy: { frequencyScore: "desc" },
          include: { _count: { select: { questions: true } } },
        },
      },
    }),
    // Latest finished scan that still has changes awaiting review.
    prisma.topicReorgJob.findFirst({
      where: { status: "COMPLETED", proposals: { some: { status: "PENDING" } } },
      orderBy: { createdAt: "desc" },
      include: {
        proposals: { where: { status: "PENDING" }, orderBy: { createdAt: "asc" } },
      },
    }),
  ]);

  // Resolution maps for rendering human-readable proposal labels.
  const subjectName = new Map(subjects.map((s) => [s.id, s.name]));
  const topicName = new Map(subjects.flatMap((s) => s.topics.map((t) => [t.id, t.name] as const)));

  const proposals: ProposalView[] = (reorgJob?.proposals ?? []).map((p) => {
    if (p.kind === "MOVE") {
      return {
        id: p.id,
        kind: "MOVE",
        label: `Move "${p.topicName}": ${subjectName.get(p.fromSubjectId ?? "") ?? "?"} → ${subjectName.get(p.toSubjectId ?? "") ?? "?"}`,
        reasoning: p.reasoning,
      };
    }
    if (p.kind === "MERGE") {
      return {
        id: p.id,
        kind: "MERGE",
        label: `Merge "${p.topicName}" → "${topicName.get(p.mergeIntoTopicId ?? "") ?? "?"}"`,
        reasoning: p.reasoning,
      };
    }
    return {
      id: p.id,
      kind: "CREATE",
      label: `Add "${p.topicName}" to ${subjectName.get(p.toSubjectId ?? "") ?? "?"}`,
      reasoning: p.reasoning,
    };
  });

  // Lean shape for the manual move/merge dropdowns.
  const subjectsLite: SubjectWithTopics[] = subjects.map((s) => ({
    id: s.id,
    name: s.name,
    topics: s.topics.map((t) => ({ id: t.id, name: t.name })),
  }));

  return (
    <div className="space-y-6">
      <h1 className="font-display text-2xl font-bold">Topics</h1>

      {reorgJob && proposals.length > 0 && (
        <ReorgReview jobId={reorgJob.id} proposals={proposals} />
      )}

      {subjects.map((s) => (
        <Card key={s.id}>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              {s.name}
              <Badge variant="muted">{s.topics.length}</Badge>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {s.topics.length === 0 && (
              <p className="text-sm text-muted-foreground">
                No topics yet — run discovery from Subjects.
              </p>
            )}
            {s.topics.map((t) => (
              <TopicRow
                key={t.id}
                topic={{
                  id: t.id,
                  name: t.name,
                  subjectId: s.id,
                  frequencyScore: t.frequencyScore,
                  questionCount: t._count.questions,
                }}
                subjects={subjectsLite}
              />
            ))}
          </CardContent>
        </Card>
      ))}
      {subjects.length === 0 && (
        <p className="text-sm text-muted-foreground">No subjects yet.</p>
      )}
    </div>
  );
}
