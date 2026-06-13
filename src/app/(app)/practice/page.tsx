import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { PracticeBuilder } from "@/components/practice-builder";

export default async function PracticePage() {
  const session = await auth();
  if (!session?.user) redirect("/login");
  const userId = (session.user as { id: string }).id;

  const [user, subjects] = await Promise.all([
    prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { rating: true, introDone: true },
    }),
    prisma.subject.findMany({
      orderBy: { name: "asc" },
      select: {
        id: true,
        name: true,
        topics: {
          orderBy: { name: "asc" },
          select: { id: true, name: true },
        },
      },
    }),
  ]);

  // New users must complete the intro assessment first.
  if (!user.introDone) redirect("/dashboard");

  return <PracticeBuilder subjects={subjects} rating={user.rating} />;
}
