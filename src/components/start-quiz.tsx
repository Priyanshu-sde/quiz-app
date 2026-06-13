"use client";

import { useTransition } from "react";
import Link from "next/link";
import { startIntroQuizAction } from "@/server/actions/quiz.actions";
import { Button } from "@/components/ui/button";
import { Play, Sparkles } from "lucide-react";

export function StartQuiz({ kind }: { kind: "intro" | "adaptive" }) {
  const [pending, start] = useTransition();

  // Adaptive / regular quizzes go through the builder so the user can pick a
  // type, topics, and length.
  if (kind === "adaptive") {
    return (
      <Button size="lg" asChild>
        <Link href="/quiz/new">
          <Play className="size-4" /> Start next quiz
        </Link>
      </Button>
    );
  }

  return (
    <Button
      size="lg"
      disabled={pending}
      onClick={() => start(() => startIntroQuizAction())}
    >
      <Sparkles className="size-4" />
      {pending ? "Building quiz…" : "Start assessment"}
    </Button>
  );
}
