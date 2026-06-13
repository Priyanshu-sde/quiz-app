import { redirect } from "next/navigation";
import Link from "next/link";
import { auth } from "@/lib/auth";
import { getKnowledgeGraph } from "@/server/services/stats.service";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Network, Play } from "lucide-react";

const BAND_TONE: Record<string, string> = {
  mastered: "text-success",
  proficient: "text-primary",
  learning: "text-warning",
  weak: "text-sky-400",
  unseen: "text-muted-foreground",
};

export default async function KnowledgePage() {
  const session = await auth();
  if (!session?.user) redirect("/login");
  const userId = (session.user as { id: string }).id;

  const { graph } = await getKnowledgeGraph(userId);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 font-display text-2xl font-bold">
            <Network className="size-6 text-primary" /> Knowledge graph
          </h1>
          <p className="max-w-2xl text-muted-foreground">
            Your mastery per topic, built forward from every quiz. The{" "}
            <span className="font-medium text-foreground">weight</span> shows how much
            the engine will emphasise a topic in future quizzes — high for weak,
            high-frequency topics.
          </p>
        </div>
        <Button asChild>
          <Link href="/quiz/new">
            <Play className="size-4" /> Build a quiz
          </Link>
        </Button>
      </div>

      {graph.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            No subjects yet. Once questions exist and you take quizzes, your graph
            fills in here.
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-6 lg:grid-cols-2">
          {graph.map((s) => (
            <Card key={s.subject} className="animate-fade-up">
              <CardHeader>
                <div className="flex items-center justify-between">
                  <CardTitle>{s.subject}</CardTitle>
                  <div className="flex items-center gap-2">
                    <Badge variant="muted">
                      {s.coveredTopics}/{s.totalTopics} covered
                    </Badge>
                    {s.subjectMastery !== null && (
                      <Badge
                        variant={
                          s.subjectMastery >= 80
                            ? "success"
                            : s.subjectMastery >= 50
                              ? "warning"
                              : "muted"
                        }
                      >
                        {s.subjectMastery}% mastery
                      </Badge>
                    )}
                  </div>
                </div>
              </CardHeader>
              <CardContent className="space-y-3">
                {s.topics.map((t) => (
                  <div key={t.topic} className="space-y-1">
                    <div className="flex items-center justify-between text-sm">
                      <span className="flex items-center gap-2 truncate">
                        <span className="truncate">{t.topic}</span>
                        <span
                          className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground"
                          title="Interview frequency"
                        >
                          freq {t.frequency}
                        </span>
                      </span>
                      <span className={cn("font-mono text-xs", BAND_TONE[t.band])}>
                        {t.mastery === null ? "unseen" : `${t.mastery}%`}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <Progress value={t.mastery ?? 0} className="flex-1" />
                      <span
                        className="w-20 shrink-0 text-right font-mono text-[10px] text-muted-foreground"
                        title="Next-quiz weight: weakness × frequency"
                      >
                        weight {t.weight}
                      </span>
                    </div>
                  </div>
                ))}
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
