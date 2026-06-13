import { notFound, redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { getPlayableQuiz } from "@/server/services/quiz.service";
import { QuizRunner, type RunnerQuestion } from "@/components/quiz-runner";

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
  if (quiz.status === "COMPLETED") redirect("/dashboard");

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
