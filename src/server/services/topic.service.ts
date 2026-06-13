import { prisma } from "@/lib/prisma";
import { discoverTopics } from "@/lib/ai/agents/topic-discovery";
import { organizeTaxonomy } from "@/lib/ai/agents/taxonomy-organizer";
import { audit } from "./audit.service";

// Cap CREATE proposals per subject so an exhaustiveness pass on a sparse subject
// doesn't bury the admin in hundreds of rows to review.
const MAX_ADDITIONS_PER_SUBJECT = 40;

// ---------------------------------------------------------------------------
// Data migrations — shared by AI-apply and the manual admin controls.
// ---------------------------------------------------------------------------

/** Move a topic (and all its questions) to another subject. */
export async function moveTopic(topicId: string, toSubjectId: string) {
  const topic = await prisma.topic.findUniqueOrThrow({ where: { id: topicId } });
  if (topic.subjectId === toSubjectId) return; // no-op

  const subject = await prisma.subject.findUniqueOrThrow({ where: { id: toSubjectId } });
  const clash = await prisma.topic.findFirst({
    where: { subjectId: toSubjectId, name: topic.name },
    select: { id: true },
  });
  if (clash) {
    throw new Error(
      `"${subject.name}" already has a topic named "${topic.name}". Merge into it instead of moving.`,
    );
  }

  await prisma.$transaction([
    prisma.topic.update({ where: { id: topicId }, data: { subjectId: toSubjectId } }),
    prisma.question.updateMany({ where: { topicId }, data: { subjectId: toSubjectId } }),
  ]);

  await audit({
    action: "topic.moved",
    entityType: "topic",
    entityId: topicId,
    metadata: { from: topic.subjectId, to: toSubjectId, name: topic.name },
  });
}

/**
 * Merge the source topic into the target (survivor). Questions are repointed to the
 * target (and its subject); the source's per-user stats are dropped; the source is deleted.
 */
export async function mergeTopic(sourceId: string, targetId: string) {
  if (sourceId === targetId) throw new Error("Cannot merge a topic into itself.");

  const [source, target] = await Promise.all([
    prisma.topic.findUniqueOrThrow({ where: { id: sourceId } }),
    prisma.topic.findUniqueOrThrow({ where: { id: targetId } }),
  ]);

  await prisma.$transaction([
    prisma.question.updateMany({
      where: { topicId: sourceId },
      data: { topicId: targetId, subjectId: target.subjectId },
    }),
    // Keep the survivor's stats; drop the source's per-user history.
    prisma.userTopicStat.deleteMany({ where: { topicId: sourceId } }),
    prisma.topic.delete({ where: { id: sourceId } }),
  ]);

  await audit({
    action: "topic.merged",
    entityType: "topic",
    entityId: targetId,
    metadata: { source: source.name, target: target.name },
  });
}

/** Create (or upsert) a topic under a subject. */
export async function createTopic(
  subjectId: string,
  name: string,
  importanceScore = 50,
  frequencyScore = 50,
) {
  const topic = await prisma.topic.upsert({
    where: { subjectId_name: { subjectId, name: name.trim() } },
    create: { subjectId, name: name.trim(), importanceScore, frequencyScore },
    update: {}, // already exists — leave as-is
    select: { id: true },
  });
  await audit({
    action: "topic.created",
    entityType: "topic",
    entityId: topic.id,
    metadata: { subjectId, name },
  });
  return topic;
}

/** Rename a topic, guarding against a name clash within the same subject. */
export async function renameTopic(topicId: string, name: string) {
  const next = name.trim();
  if (next.length < 2) throw new Error("Topic name too short.");
  const topic = await prisma.topic.findUniqueOrThrow({ where: { id: topicId } });
  const clash = await prisma.topic.findFirst({
    where: { subjectId: topic.subjectId, name: next, id: { not: topicId } },
    select: { id: true },
  });
  if (clash) throw new Error(`This subject already has a topic named "${next}".`);

  await prisma.topic.update({ where: { id: topicId }, data: { name: next } });
  await audit({
    action: "topic.renamed",
    entityType: "topic",
    entityId: topicId,
    metadata: { from: topic.name, to: next },
  });
}

// ---------------------------------------------------------------------------
// AI taxonomy scan → proposals (reviewed by the admin before applying).
// ---------------------------------------------------------------------------

export async function runTopicReorgScan(jobId: string) {
  const job = await prisma.topicReorgJob.update({
    where: { id: jobId },
    data: { status: "RUNNING" },
  });

  try {
    // Full catalog (needed for cross-subject moves/merges even in SUBJECT scope).
    const subjects = await prisma.subject.findMany({
      orderBy: { name: "asc" },
      include: {
        topics: {
          select: { id: true, name: true, _count: { select: { questions: true } } },
        },
      },
    });

    // Resolution maps (case-insensitive).
    const subjectByName = new Map(subjects.map((s) => [s.name.toLowerCase(), s]));
    const topicId = (subjectName: string, topicName: string): string | null => {
      const s = subjectByName.get(subjectName.toLowerCase());
      const t = s?.topics.find((t) => t.name.toLowerCase() === topicName.toLowerCase());
      return t?.id ?? null;
    };

    const inScope = (subjectName: string) =>
      job.scope === "GLOBAL" ||
      (!!job.subjectId && subjectByName.get(subjectName.toLowerCase())?.id === job.subjectId);

    const proposals: {
      kind: "MOVE" | "MERGE" | "CREATE";
      topicId?: string | null;
      topicName: string;
      fromSubjectId?: string | null;
      toSubjectId?: string | null;
      mergeIntoTopicId?: string | null;
      importanceScore?: number | null;
      frequencyScore?: number | null;
      reasoning: string;
    }[] = [];

    // --- Moves + merges (one cross-subject organizer pass) ---
    const plan = await organizeTaxonomy({
      subjects: subjects.map((s) => ({
        name: s.name,
        topics: s.topics.map((t) => ({ name: t.name, questionCount: t._count.questions })),
      })),
    });

    for (const m of plan.moves) {
      if (!inScope(m.fromSubject)) continue;
      const tId = topicId(m.fromSubject, m.topic);
      const toSubject = subjectByName.get(m.toSubject.toLowerCase());
      if (!tId || !toSubject) continue; // unresolved → skip
      proposals.push({
        kind: "MOVE",
        topicId: tId,
        topicName: m.topic,
        fromSubjectId: subjectByName.get(m.fromSubject.toLowerCase())?.id,
        toSubjectId: toSubject.id,
        reasoning: m.reason,
      });
    }

    for (const m of plan.merges) {
      if (!inScope(m.fromSubject)) continue;
      const srcId = topicId(m.fromSubject, m.topic);
      const tgtId = topicId(m.intoSubject, m.intoTopic);
      if (!srcId || !tgtId || srcId === tgtId) continue;
      proposals.push({
        kind: "MERGE",
        topicId: srcId,
        topicName: m.topic,
        fromSubjectId: subjectByName.get(m.fromSubject.toLowerCase())?.id,
        mergeIntoTopicId: tgtId,
        reasoning: `Merge into "${m.intoTopic}" (${m.intoSubject}). ${m.reason}`,
      });
    }

    // --- Additions for exhaustiveness (reuse discoverTopics per in-scope subject) ---
    const scopeSubjects =
      job.scope === "GLOBAL" ? subjects : subjects.filter((s) => s.id === job.subjectId);

    for (const s of scopeSubjects) {
      const existing = new Set(s.topics.map((t) => t.name.toLowerCase()));
      const { topics } = await discoverTopics(s.name);
      let added = 0;
      for (const t of topics) {
        if (added >= MAX_ADDITIONS_PER_SUBJECT) break;
        if (existing.has(t.name.trim().toLowerCase())) continue;
        existing.add(t.name.trim().toLowerCase());
        proposals.push({
          kind: "CREATE",
          topicName: t.name.trim(),
          toSubjectId: s.id,
          importanceScore: t.importanceScore,
          frequencyScore: t.frequencyScore,
          reasoning: `Missing from "${s.name}" — add for exhaustive coverage.`,
        });
        added++;
      }
    }

    if (proposals.length) {
      await prisma.topicReorgProposal.createMany({
        data: proposals.map((p) => ({ jobId, ...p })),
      });
    }

    await prisma.topicReorgJob.update({
      where: { id: jobId },
      data: { status: "COMPLETED" },
    });
    await audit({
      action: "topics.reorg_scanned",
      entityType: "topicReorgJob",
      entityId: jobId,
      metadata: {
        scope: job.scope,
        subjectId: job.subjectId,
        moves: plan.moves.length,
        merges: plan.merges.length,
        proposals: proposals.length,
      },
    });
  } catch (e) {
    const status = (e as { status?: number })?.status;
    const error =
      status === 401 || status === 403
        ? `Anthropic auth failed (${status}): check ANTHROPIC_API_KEY.`
        : String(e);
    await prisma.topicReorgJob.update({
      where: { id: jobId },
      data: { status: "FAILED", error },
    });
    throw e;
  }
}

/** Apply a single proposal. Throws on conflict so the caller can surface it. */
export async function applyProposal(proposalId: string) {
  const p = await prisma.topicReorgProposal.findUniqueOrThrow({ where: { id: proposalId } });
  if (p.status !== "PENDING") return;

  if (p.kind === "MOVE") {
    if (!p.topicId || !p.toSubjectId) throw new Error("Incomplete move proposal.");
    await moveTopic(p.topicId, p.toSubjectId);
  } else if (p.kind === "MERGE") {
    if (!p.topicId || !p.mergeIntoTopicId) throw new Error("Incomplete merge proposal.");
    await mergeTopic(p.topicId, p.mergeIntoTopicId);
  } else {
    if (!p.toSubjectId) throw new Error("Incomplete create proposal.");
    await createTopic(
      p.toSubjectId,
      p.topicName,
      p.importanceScore ?? 50,
      p.frequencyScore ?? 50,
    );
  }

  await prisma.topicReorgProposal.update({
    where: { id: proposalId },
    data: { status: "APPLIED" },
  });
}

/** Apply every PENDING proposal for a job, skipping ones that no longer apply. */
export async function applyAllForJob(jobId: string) {
  // Each applyProposal re-reads current state, so a stale reference (e.g. a topic
  // already merged away) just throws and is skipped — order isn't load-bearing.
  const pending = await prisma.topicReorgProposal.findMany({
    where: { jobId, status: "PENDING" },
    orderBy: { createdAt: "asc" },
    select: { id: true },
  });

  let applied = 0;
  let skipped = 0;
  for (const { id } of pending) {
    try {
      await applyProposal(id);
      applied++;
    } catch (err) {
      skipped++;
      console.error("[reorg] proposal skipped:", id, err);
    }
  }
  return { applied, skipped };
}
