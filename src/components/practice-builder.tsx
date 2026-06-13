"use client";

import { useState, useTransition } from "react";
import { startPracticeAction } from "@/server/actions/practice.actions";
import { PracticeRunner } from "@/components/practice-runner";
import type { PracticeSession } from "@/server/services/practice.service";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import {
  Brain,
  Dices,
  Flame,
  GraduationCap,
  Shuffle,
  Snowflake,
  Sparkles,
  Target,
} from "lucide-react";

type QuizType = "ADAPTIVE" | "NORMAL" | "WEAK_TOPICS" | "HARD" | "RANDOM";

interface TopicLite {
  id: string;
  name: string;
}
interface SubjectLite {
  id: string;
  name: string;
  topics: TopicLite[];
}

const TYPES: {
  key: QuizType;
  label: string;
  desc: string;
  icon: React.ReactNode;
}[] = [
  {
    key: "ADAPTIVE",
    label: "Adaptive",
    desc: "Knowledge-graph driven — weak & high-frequency topics, plus a slice of random exploration.",
    icon: <Brain className="size-5" />,
  },
  {
    key: "WEAK_TOPICS",
    label: "Strengthen weak topics",
    desc: "Targets the topics you score lowest on to shore up your gaps.",
    icon: <Snowflake className="size-5" />,
  },
  {
    key: "NORMAL",
    label: "Normal",
    desc: "A balanced set with questions around your current rating.",
    icon: <Target className="size-5" />,
  },
  {
    key: "HARD",
    label: "Hard",
    desc: "Questions pitched above your rating — a real challenge.",
    icon: <Flame className="size-5" />,
  },
  {
    key: "RANDOM",
    label: "Random",
    desc: "Pure luck of the draw within your rating range. No weighting.",
    icon: <Dices className="size-5" />,
  },
];

const SIZES = [5, 10, 15, 20];

export function PracticeBuilder({
  subjects,
  rating,
}: {
  subjects: SubjectLite[];
  rating: number;
}) {
  const [type, setType] = useState<QuizType>("ADAPTIVE");
  const [size, setSize] = useState(10);
  const [randomSubjects, setRandomSubjects] = useState(false);
  const [selectedTopics, setSelectedTopics] = useState<Set<string>>(new Set());
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const [session, setSession] = useState<PracticeSession | null>(null);

  function toggleTopic(id: string) {
    setSelectedTopics((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleSubject(s: SubjectLite) {
    setSelectedTopics((prev) => {
      const next = new Set(prev);
      const allOn = s.topics.every((t) => next.has(t.id));
      for (const t of s.topics) {
        if (allOn) next.delete(t.id);
        else next.add(t.id);
      }
      return next;
    });
  }

  function launch() {
    setError("");
    start(async () => {
      try {
        const s = await startPracticeAction({
          type,
          size,
          topicIds: randomSubjects ? [] : Array.from(selectedTopics),
          subjectIds: [],
          randomSubjects,
        });
        setSession(s);
      } catch {
        setError(
          "Couldn't build a practice set with those settings. Try a different type or widen your topics.",
        );
      }
    });
  }

  if (session) {
    return (
      <PracticeRunner
        quizId={session.quizId}
        questions={session.questions}
        onExit={() => setSession(null)}
      />
    );
  }

  const topicCount = selectedTopics.size;

  return (
    <div className="mx-auto max-w-3xl space-y-8 animate-fade-up">
      <div>
        <div className="mb-1 flex items-center gap-2">
          <GraduationCap className="size-6 text-primary" />
          <h1 className="font-display text-2xl font-bold">Practice mode</h1>
        </div>
        <p className="text-muted-foreground">
          Answer at your own pace with instant feedback after every question. End
          whenever you like — your answers count toward your rating and knowledge
          graph. Your rating is{" "}
          <span className="font-mono text-foreground">{rating}</span>.
        </p>
      </div>

      {/* Set type */}
      <section className="space-y-3">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
          Type
        </h2>
        <div className="grid gap-3 sm:grid-cols-2">
          {TYPES.map((t) => {
            const active = type === t.key;
            return (
              <button
                key={t.key}
                onClick={() => setType(t.key)}
                className={cn(
                  "flex items-start gap-3 rounded-xl border p-4 text-left transition-all",
                  active
                    ? "border-primary bg-primary/10 ring-1 ring-primary"
                    : "border-border bg-secondary/30 hover:border-primary/40",
                )}
              >
                <span
                  className={cn(
                    "grid size-10 shrink-0 place-items-center rounded-lg",
                    active ? "bg-primary text-primary-foreground" : "bg-secondary",
                  )}
                >
                  {t.icon}
                </span>
                <span>
                  <span className="font-medium">{t.label}</span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">
                    {t.desc}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Length */}
      <section className="space-y-3">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
          Length
        </h2>
        <div className="flex gap-2">
          {SIZES.map((n) => (
            <button
              key={n}
              onClick={() => setSize(n)}
              className={cn(
                "h-11 w-16 rounded-lg border font-mono text-sm transition-colors",
                size === n
                  ? "border-primary bg-primary/10 text-foreground"
                  : "border-border bg-secondary/30 text-muted-foreground hover:border-primary/40",
              )}
            >
              {n} Q
            </button>
          ))}
        </div>
      </section>

      {/* Topic selection */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
            Topics
          </h2>
          <Button
            variant={randomSubjects ? "default" : "outline"}
            size="sm"
            onClick={() => setRandomSubjects((v) => !v)}
          >
            <Shuffle className="size-4" />
            Surprise me
          </Button>
        </div>

        {randomSubjects ? (
          <Card>
            <CardContent className="flex items-center gap-3 py-5 text-sm text-muted-foreground">
              <Sparkles className="size-5 text-primary" />
              We&apos;ll randomly span a handful of subjects for you. Topic selection
              is disabled.
            </CardContent>
          </Card>
        ) : (
          <>
            <p className="text-xs text-muted-foreground">
              {topicCount === 0
                ? "No topics selected — questions can come from anywhere."
                : `${topicCount} topic${topicCount === 1 ? "" : "s"} selected.`}
            </p>
            <div className="space-y-4">
              {subjects.map((s) => {
                const allOn = s.topics.length > 0 && s.topics.every((t) => selectedTopics.has(t.id));
                return (
                  <div key={s.id} className="rounded-xl border border-border/60 p-4">
                    <div className="mb-2 flex items-center justify-between">
                      <span className="text-sm font-medium">{s.name}</span>
                      <button
                        onClick={() => toggleSubject(s)}
                        className="text-xs text-primary hover:underline"
                      >
                        {allOn ? "Clear" : "Select all"}
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {s.topics.map((t) => {
                        const on = selectedTopics.has(t.id);
                        return (
                          <button key={t.id} onClick={() => toggleTopic(t.id)}>
                            <Badge variant={on ? "default" : "muted"} className="cursor-pointer">
                              {t.name}
                            </Badge>
                          </button>
                        );
                      })}
                      {s.topics.length === 0 && (
                        <span className="text-xs text-muted-foreground">No topics yet.</span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </section>

      {error && <p className="text-sm text-destructive">{error}</p>}

      <div className="flex items-center justify-end gap-3 border-t border-border/60 pt-5">
        <span className="font-mono text-sm text-muted-foreground">
          {size} questions · {TYPES.find((t) => t.key === type)?.label}
        </span>
        <Button size="lg" disabled={pending} onClick={launch}>
          {pending ? "Building…" : "Start practice"}
        </Button>
      </div>
    </div>
  );
}
