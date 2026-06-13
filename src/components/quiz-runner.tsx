"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { submitQuizAction } from "@/server/actions/quiz.actions";
import type { QuizResult } from "@/server/services/quiz.service";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";
import { ArrowDownRight, ArrowUpRight, Check, ChevronLeft, ChevronRight, Timer, X } from "lucide-react";

type Choice = "A" | "B" | "C" | "D";

function fmt(ms: number): string {
  const s = Math.floor(ms / 1000);
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, "0")}`;
}

export interface RunnerQuestion {
  id: string;
  difficulty: number;
  question: string;
  optionA: string;
  optionB: string;
  optionC: string;
  optionD: string;
  subject: string;
  topic: string;
}

const LETTERS: Choice[] = ["A", "B", "C", "D"];

export function QuizRunner({
  quizId,
  questions,
  type,
}: {
  quizId: string;
  questions: RunnerQuestion[];
  type: string;
}) {
  const [idx, setIdx] = useState(0);
  const [answers, setAnswers] = useState<Record<string, Choice>>({});
  const [result, setResult] = useState<QuizResult | null>(null);
  const [pending, start] = useTransition();

  // Track per-question dwell time.
  const times = useRef<Record<string, number>>({});
  const enteredAt = useRef<number>(Date.now());

  // Count-up stopwatch for the whole quiz.
  const startedAt = useRef<number>(Date.now());
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    if (result) return; // freeze once submitted
    const t = setInterval(() => setElapsed(Date.now() - startedAt.current), 1000);
    return () => clearInterval(t);
  }, [result]);

  const q = questions[idx];
  const answered = Object.keys(answers).length;
  const isLast = idx === questions.length - 1;

  function recordTime(id: string) {
    const dt = Date.now() - enteredAt.current;
    times.current[id] = (times.current[id] ?? 0) + dt;
    enteredAt.current = Date.now();
  }

  function go(to: number) {
    recordTime(q.id);
    setIdx(to);
  }

  function pick(choice: Choice) {
    setAnswers((a) => ({ ...a, [q.id]: choice }));
  }

  function submit() {
    recordTime(q.id);
    const payload = {
      quizId,
      durationMs: Date.now() - startedAt.current,
      answers: questions.map((qq) => ({
        questionId: qq.id,
        selected: answers[qq.id] ?? null,
        solveMs: times.current[qq.id] ?? 0,
      })),
    };
    start(async () => {
      const r = await submitQuizAction(payload);
      setResult(r);
    });
  }

  if (result) return <QuizResults result={result} />;

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <div className="flex items-center justify-between">
        <Badge variant="muted">{type}</Badge>
        <div className="flex items-center gap-3">
          <span className="flex items-center gap-1 font-mono text-sm text-muted-foreground tabular-nums">
            <Timer className="size-4" /> {fmt(elapsed)}
          </span>
          <span className="font-mono text-sm text-muted-foreground">
            {idx + 1} / {questions.length}
          </span>
        </div>
      </div>
      <Progress value={((idx + 1) / questions.length) * 100} />

      <Card key={q.id} className="animate-fade-up">
        <CardHeader>
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <span className="font-medium text-foreground">{q.subject}</span>·{q.topic}
            <Badge variant="muted" className="ml-auto">
              diff {q.difficulty}
            </Badge>
          </div>
          <CardTitle className="mt-2 text-xl leading-snug">{q.question}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2.5">
          {LETTERS.map((L) => {
            const text = q[`option${L}` as keyof RunnerQuestion] as string;
            const active = answers[q.id] === L;
            return (
              <button
                key={L}
                onClick={() => pick(L)}
                className={cn(
                  "flex w-full items-start gap-3 rounded-xl border p-4 text-left transition-all",
                  active
                    ? "border-primary bg-primary/10 ring-1 ring-primary"
                    : "border-border bg-secondary/30 hover:border-primary/40 hover:bg-secondary/50",
                )}
              >
                <span
                  className={cn(
                    "grid size-7 shrink-0 place-items-center rounded-md font-mono text-sm font-semibold",
                    active ? "bg-primary text-primary-foreground" : "bg-secondary",
                  )}
                >
                  {L}
                </span>
                <span className="pt-0.5 text-sm">{text}</span>
              </button>
            );
          })}
        </CardContent>
      </Card>

      <div className="flex items-center justify-between">
        <Button variant="outline" onClick={() => go(Math.max(0, idx - 1))} disabled={idx === 0}>
          <ChevronLeft className="size-4" /> Back
        </Button>
        <span className="text-xs text-muted-foreground">{answered} answered</span>
        {isLast ? (
          <Button onClick={submit} disabled={pending}>
            {pending ? "Scoring…" : "Submit quiz"}
          </Button>
        ) : (
          <Button onClick={() => go(idx + 1)}>
            Next <ChevronRight className="size-4" />
          </Button>
        )}
      </div>
    </div>
  );
}

export function QuizResults({ result }: { result: QuizResult }) {
  const up = result.delta >= 0;
  const map = useMemo(
    () => new Map(result.breakdown.map((b) => [b.questionId, b])),
    [result],
  );
  void map;

  return (
    <div className="mx-auto max-w-2xl space-y-6 animate-fade-up">
      <Card>
        <CardContent className="flex flex-col items-center gap-3 py-8 text-center">
          <p className="text-sm uppercase tracking-wider text-muted-foreground">Quiz complete</p>
          <p className="font-display text-5xl font-extrabold tabular-nums">
            {result.correct}
            <span className="text-2xl text-muted-foreground">/{result.total}</span>
          </p>
          <div
            className={cn(
              "flex items-center gap-2 font-mono text-lg font-semibold",
              up ? "text-success" : "text-destructive",
            )}
          >
            {up ? <ArrowUpRight className="size-5" /> : <ArrowDownRight className="size-5" />}
            {result.oldRating} → {result.newRating} ({up ? "+" : ""}
            {result.delta})
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <Badge variant={result.status === "ESTABLISHED" ? "success" : "warning"}>
              {result.status}
            </Badge>
            <Badge variant="muted">confidence {Math.round(result.confidence * 100)}%</Badge>
            {result.durationMs > 0 && (
              <Badge variant="muted">
                <Timer className="size-3" /> {fmt(result.durationMs)}
              </Badge>
            )}
          </div>
          <Button asChild className="mt-2">
            <Link href="/dashboard">Back to dashboard</Link>
          </Button>
        </CardContent>
      </Card>

      <div className="space-y-2">
        {result.breakdown.map((b, i) => (
          <Card key={b.questionId}>
            <CardContent className="flex gap-3 p-4">
              <span
                className={cn(
                  "grid size-7 shrink-0 place-items-center rounded-md",
                  b.correct ? "bg-success/20 text-success" : "bg-destructive/20 text-destructive",
                )}
              >
                {b.correct ? <Check className="size-4" /> : <X className="size-4" />}
              </span>
              <div>
                <p className="text-sm font-medium">
                  Q{i + 1} · correct answer{" "}
                  <span className="font-mono text-primary">{b.correctAnswer}</span>
                </p>
                <p className="mt-1 text-sm text-muted-foreground">{b.explanation}</p>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
