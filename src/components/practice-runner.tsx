"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  recordPracticeAnswerAction,
  endPracticeAction,
} from "@/server/actions/practice.actions";
import type { PracticeEndResult } from "@/server/services/practice.service";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";
import {
  ArrowDownRight,
  ArrowUpRight,
  Check,
  ChevronRight,
  Lightbulb,
  RotateCcw,
  Timer,
  X,
} from "lucide-react";

type Choice = "A" | "B" | "C" | "D";

export interface PracticeQuestion {
  id: string;
  difficulty: number;
  question: string;
  optionA: string;
  optionB: string;
  optionC: string;
  optionD: string;
  correctAnswer: Choice;
  explanation: string;
  subject: string;
  topic: string;
}

const LETTERS: Choice[] = ["A", "B", "C", "D"];

function fmt(ms: number): string {
  const s = Math.floor(ms / 1000);
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, "0")}`;
}

export function PracticeRunner({
  quizId,
  questions,
  onExit,
}: {
  quizId: string;
  questions: PracticeQuestion[];
  onExit: () => void;
}) {
  const [idx, setIdx] = useState(0);
  // The picked choice for the *current* question — null until the user answers.
  const [picked, setPicked] = useState<Choice | null>(null);
  const [seen, setSeen] = useState(0); // questions answered
  const [correct, setCorrect] = useState(0);
  const [done, setDone] = useState(false);
  // Rating outcome from the server once the session is finalized (null = pending).
  const [endResult, setEndResult] = useState<PracticeEndResult | null>(null);

  // When the current question was first shown — used to record solve time.
  const enteredAt = useRef<number>(Date.now());
  const ended = useRef(false); // guard so the session is only ended once

  // Count-up stopwatch for the whole session.
  const startedAt = useRef<number>(Date.now());
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    if (done) return; // freeze on the summary screen
    const t = setInterval(() => setElapsed(Date.now() - startedAt.current), 1000);
    return () => clearInterval(t);
  }, [done]);

  const q = questions[idx];
  const isLast = idx === questions.length - 1;
  const revealed = picked !== null;

  function finish() {
    if (!ended.current) {
      ended.current = true;
      // Show the summary right away; the rating is finalized server-side and
      // populated when it resolves.
      endPracticeAction({ quizId, durationMs: Date.now() - startedAt.current })
        .then(setEndResult)
        .catch(() => setEndResult(null));
    }
    setDone(true);
  }

  function pick(choice: Choice) {
    if (revealed) return; // lock once answered
    const solveMs = Date.now() - enteredAt.current;
    setPicked(choice);
    setSeen((n) => n + 1);
    if (choice === q.correctAnswer) setCorrect((n) => n + 1);
    // Record server-side without blocking the instant feedback reveal.
    void recordPracticeAnswerAction({
      quizId,
      questionId: q.id,
      selected: choice,
      solveMs,
    }).catch(() => {});
  }

  function next() {
    if (isLast) {
      finish();
      return;
    }
    setIdx((i) => i + 1);
    setPicked(null);
    enteredAt.current = Date.now();
  }

  if (done) {
    const accuracy = seen > 0 ? Math.round((correct / seen) * 100) : 0;
    return (
      <div className="mx-auto max-w-2xl space-y-6 animate-fade-up">
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-8 text-center">
            <p className="text-sm uppercase tracking-wider text-muted-foreground">
              Practice complete
            </p>
            <p className="font-display text-5xl font-extrabold tabular-nums">
              {correct}
              <span className="text-2xl text-muted-foreground">/{seen}</span>
            </p>
            {endResult?.applied ? (
              <div
                className={cn(
                  "flex items-center gap-2 font-mono text-lg font-semibold",
                  endResult.delta >= 0 ? "text-success" : "text-destructive",
                )}
              >
                {endResult.delta >= 0 ? (
                  <ArrowUpRight className="size-5" />
                ) : (
                  <ArrowDownRight className="size-5" />
                )}
                {endResult.oldRating} → {endResult.newRating} ({endResult.delta >= 0 ? "+" : ""}
                {endResult.delta})
              </div>
            ) : (
              <p className="font-mono text-sm text-muted-foreground">
                {endResult ? "no rating change" : "finalizing rating…"}
              </p>
            )}
            <div className="flex flex-wrap items-center justify-center gap-2">
              <Badge variant={accuracy >= 60 ? "success" : "warning"}>{accuracy}% accuracy</Badge>
              <Badge variant="muted">
                <Timer className="size-3" /> {fmt(elapsed)}
              </Badge>
              {endResult?.applied && (
                <Badge variant={endResult.status === "ESTABLISHED" ? "success" : "warning"}>
                  {endResult.status}
                </Badge>
              )}
            </div>
            <div className="mt-2 flex gap-3">
              <Button variant="outline" onClick={onExit}>
                <RotateCcw className="size-4" /> New session
              </Button>
              <Button asChild>
                <Link href="/dashboard">Back to dashboard</Link>
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <div className="flex items-center justify-between">
        <Badge variant="muted">Practice</Badge>
        <div className="flex items-center gap-3">
          <span className="flex items-center gap-1 font-mono text-sm text-muted-foreground tabular-nums">
            <Timer className="size-4" /> {fmt(elapsed)}
          </span>
          <span className="font-mono text-sm text-muted-foreground">
            {idx + 1} / {questions.length}
          </span>
          <Button variant="outline" size="sm" onClick={finish}>
            End practice
          </Button>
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
            const text = q[`option${L}` as keyof PracticeQuestion] as string;
            const isCorrect = L === q.correctAnswer;
            const isPicked = picked === L;

            // After reveal: correct option goes green; a wrong pick goes red.
            const tone = !revealed
              ? isPicked
                ? "border-primary bg-primary/10 ring-1 ring-primary"
                : "border-border bg-secondary/30 hover:border-primary/40 hover:bg-secondary/50"
              : isCorrect
                ? "border-success bg-success/10 ring-1 ring-success"
                : isPicked
                  ? "border-destructive bg-destructive/10 ring-1 ring-destructive"
                  : "border-border bg-secondary/30 opacity-70";

            return (
              <button
                key={L}
                onClick={() => pick(L)}
                disabled={revealed}
                className={cn(
                  "flex w-full items-start gap-3 rounded-xl border p-4 text-left transition-all",
                  tone,
                  revealed && "cursor-default",
                )}
              >
                <span
                  className={cn(
                    "grid size-7 shrink-0 place-items-center rounded-md font-mono text-sm font-semibold",
                    !revealed
                      ? isPicked
                        ? "bg-primary text-primary-foreground"
                        : "bg-secondary"
                      : isCorrect
                        ? "bg-success text-success-foreground"
                        : isPicked
                          ? "bg-destructive text-destructive-foreground"
                          : "bg-secondary",
                  )}
                >
                  {revealed && isCorrect ? (
                    <Check className="size-4" />
                  ) : revealed && isPicked ? (
                    <X className="size-4" />
                  ) : (
                    L
                  )}
                </span>
                <span className="pt-0.5 text-sm">{text}</span>
              </button>
            );
          })}
        </CardContent>
      </Card>

      {revealed && (
        <Card className="animate-fade-up border-primary/30 bg-primary/5">
          <CardContent className="flex gap-3 p-4">
            <Lightbulb className="size-5 shrink-0 text-primary" />
            <div>
              <p className="text-sm font-medium">
                {picked === q.correctAnswer ? "Correct!" : "Not quite."} The answer is{" "}
                <span className="font-mono text-primary">{q.correctAnswer}</span>.
              </p>
              <p className="mt-1 text-sm text-muted-foreground">{q.explanation}</p>
            </div>
          </CardContent>
        </Card>
      )}

      <div className="flex items-center justify-between">
        <span className="text-xs text-muted-foreground">
          {seen} answered · {correct} correct
        </span>
        <Button onClick={next} disabled={!revealed}>
          {isLast ? "Finish" : "Next"} <ChevronRight className="size-4" />
        </Button>
      </div>
    </div>
  );
}
