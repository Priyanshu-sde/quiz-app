import { notFound, redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { getPlayableQuiz, getQuizResult } from "@/server/services/quiz.service";
import { QuizRunner, QuizResults, type RunnerQuestion } from "@/components/quiz-runner";

export default async function QuizPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const session = await auth();
  if (!session?.user) redirect("/login");
  const userId = (session.user as { id: string }).id;

  const quiz = await getPlayableQuiz(id, userId);
  if (!quiz) notFound();

  // A completed quiz shows its results recap. This also handles the automatic
  // route refresh Next.js triggers after the submit Server Action: the page
  // re-runs, finds the quiz COMPLETED, and renders results instead of bouncing
  // to the dashboard.
  if (quiz.status === "COMPLETED") {
    const result = await getQuizResult(id, userId);
    if (!result) redirect("/dashboard");
    return <QuizResults result={result} />;
  }

  const questions: RunnerQuestion[] = quiz.questions.map((qq) => ({
    id: qq.question.id,
    difficulty: qq.question.difficulty,
    question: qq.question.question,
    optionA: qq.question.optionA,
    optionB: qq.question.optionB,
    optionC: qq.question.optionC,
    optionD: qq.question.optionD,
    subject: qq.question.subject.name,
    topic: qq.question.topic.name,
  }));

  return <QuizRunner quizId={quiz.id} questions={questions} type={quiz.type} />;
}
