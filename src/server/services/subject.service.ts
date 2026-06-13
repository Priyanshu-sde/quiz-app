import { prisma } from "@/lib/prisma";
import { slugify } from "@/lib/utils";
import { audit } from "./audit.service";

export async function createSubject(name: string, description?: string) {
  const slug = slugify(name);
  const subject = await prisma.subject.create({
    data: { name: name.trim(), slug, description },
  });
  await audit({
    action: "subject.created",
    entityType: "subject",
    entityId: subject.id,
    metadata: { name },
  });
  return subject;
}

export async function listSubjectsWithCounts() {
  return prisma.subject.findMany({
    orderBy: { name: "asc" },
    include: {
      _count: { select: { topics: true, questions: true } },
    },
  });
}
