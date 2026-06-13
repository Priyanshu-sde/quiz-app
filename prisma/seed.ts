import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();
const DIM = Number(process.env.EMBEDDING_DIM ?? 1024);

function randomVec(dim: number): number[] {
  const v = Array.from({ length: dim }, () => Math.random() * 2 - 1);
  const norm = Math.sqrt(v.reduce((s, x) => s + x * x, 0)) || 1;
  return v.map((x) => x / norm);
}

const SUBJECTS = [
  "DBMS",
  "Operating Systems",
  "Computer Networks",
  "OOP",
  "System Design",
  "Software Engineering",
  "JavaScript",
  "React",
  "Node.js",
  "Backend Engineering",
];

// A small starter set of topics per subject (AI discovery expands these).
const TOPICS: Record<string, [string, number, number][]> = {
  DBMS: [
    ["Normalization", 90, 85],
    ["ACID", 85, 80],
    ["Indexing", 88, 82],
    ["Isolation Levels", 80, 70],
    ["Joins", 75, 78],
  ],
  "Operating Systems": [
    ["Processes & Threads", 90, 88],
    ["Deadlocks", 82, 75],
    ["Scheduling", 80, 72],
    ["Virtual Memory", 78, 70],
  ],
  "Computer Networks": [
    ["TCP/IP", 92, 88],
    ["HTTP", 85, 84],
    ["DNS", 70, 68],
  ],
  OOP: [
    ["SOLID", 88, 80],
    ["Inheritance vs Composition", 82, 76],
    ["Polymorphism", 80, 74],
  ],
  "System Design": [
    ["Caching", 90, 86],
    ["Load Balancing", 88, 82],
    ["CAP Theorem", 80, 78],
  ],
  "Software Engineering": [["Design Patterns", 80, 72]],
  JavaScript: [
    ["Closures", 88, 84],
    ["Event Loop", 90, 86],
    ["Promises", 85, 80],
  ],
  React: [
    ["Hooks", 90, 88],
    ["Reconciliation", 78, 70],
  ],
  "Node.js": [["Event Loop", 85, 80]],
  "Backend Engineering": [["REST vs gRPC", 78, 70]],
};

// Demo questions so the app is playable before AI generation runs.
type DemoQ = {
  subject: string;
  topic: string;
  difficulty: number;
  question: string;
  options: [string, string, string, string];
  correct: "A" | "B" | "C" | "D";
  explanation: string;
  tags: string[];
};

const DEMO: DemoQ[] = [
  {
    subject: "DBMS",
    topic: "Normalization",
    difficulty: 1100,
    question: "Which normal form eliminates transitive functional dependencies?",
    options: ["1NF", "2NF", "3NF", "BCNF"],
    correct: "C",
    explanation: "3NF removes transitive dependencies; BCNF is a stricter form addressing certain anomalies 3NF misses.",
    tags: ["normalization", "3nf"],
  },
  {
    subject: "DBMS",
    topic: "ACID",
    difficulty: 1500,
    question: "In ACID, which property guarantees committed data survives a crash?",
    options: ["Atomicity", "Consistency", "Isolation", "Durability"],
    correct: "D",
    explanation: "Durability ensures committed transactions persist even after a system failure, typically via write-ahead logging.",
    tags: ["acid", "durability"],
  },
  {
    subject: "Operating Systems",
    topic: "Deadlocks",
    difficulty: 1700,
    question: "Which is NOT one of the four Coffman conditions for deadlock?",
    options: ["Mutual exclusion", "Hold and wait", "Preemption", "Circular wait"],
    correct: "C",
    explanation: "Deadlock requires NO preemption. Allowing preemption breaks the condition, so 'Preemption' itself is not a requirement.",
    tags: ["deadlock", "coffman"],
  },
  {
    subject: "Operating Systems",
    topic: "Scheduling",
    difficulty: 1200,
    question: "Which scheduling algorithm can cause starvation of long jobs?",
    options: ["FCFS", "Round Robin", "Shortest Job First", "FIFO"],
    correct: "C",
    explanation: "SJF favors short jobs; a stream of short jobs can starve long ones indefinitely.",
    tags: ["scheduling", "starvation"],
  },
  {
    subject: "Computer Networks",
    topic: "TCP/IP",
    difficulty: 1400,
    question: "Which TCP mechanism prevents a fast sender from overwhelming a slow receiver?",
    options: ["Congestion control", "Flow control", "Slow start", "Nagle's algorithm"],
    correct: "B",
    explanation: "Flow control (the receiver's advertised window) protects the receiver; congestion control protects the network.",
    tags: ["tcp", "flow-control"],
  },
  {
    subject: "Computer Networks",
    topic: "HTTP",
    difficulty: 900,
    question: "Which HTTP status code indicates a resource was not found?",
    options: ["301", "403", "404", "500"],
    correct: "C",
    explanation: "404 Not Found. 403 is forbidden, 301 is a permanent redirect, 500 is a server error.",
    tags: ["http", "status-codes"],
  },
  {
    subject: "OOP",
    topic: "SOLID",
    difficulty: 1600,
    question: "The 'D' in SOLID stands for which principle?",
    options: [
      "Decorator pattern",
      "Dependency Inversion",
      "Data hiding",
      "Delegation",
    ],
    correct: "B",
    explanation: "Dependency Inversion: depend on abstractions, not concretions.",
    tags: ["solid", "dip"],
  },
  {
    subject: "System Design",
    topic: "CAP Theorem",
    difficulty: 1900,
    question: "Under a network partition, a CP system sacrifices which property?",
    options: ["Consistency", "Availability", "Partition tolerance", "Durability"],
    correct: "B",
    explanation: "CAP: during a partition you choose C or A. A CP system stays consistent by rejecting requests, sacrificing availability.",
    tags: ["cap", "distributed"],
  },
  {
    subject: "System Design",
    topic: "Caching",
    difficulty: 1500,
    question: "Which cache strategy writes to cache and DB simultaneously?",
    options: ["Write-back", "Write-around", "Write-through", "Cache-aside"],
    correct: "C",
    explanation: "Write-through writes cache and store together — consistent but higher write latency.",
    tags: ["caching", "write-through"],
  },
  {
    subject: "JavaScript",
    topic: "Event Loop",
    difficulty: 1700,
    question: "In JS, which queue is drained completely before the next macrotask?",
    options: ["Macrotask queue", "Microtask queue", "Render queue", "Timer queue"],
    correct: "B",
    explanation: "All microtasks (promises) run to completion between macrotasks.",
    tags: ["event-loop", "microtask"],
  },
  {
    subject: "JavaScript",
    topic: "Closures",
    difficulty: 1300,
    question: "A closure gives a function access to which scope after the outer function returns?",
    options: ["Global only", "Its own only", "The enclosing lexical scope", "No scope"],
    correct: "C",
    explanation: "Closures retain access to variables in their enclosing lexical scope even after that scope has returned.",
    tags: ["closures", "scope"],
  },
  {
    subject: "React",
    topic: "Hooks",
    difficulty: 1400,
    question: "Why must hooks not be called inside conditionals?",
    options: [
      "Performance",
      "React relies on call order across renders",
      "ESLint forbids it",
      "They throw at build time",
    ],
    correct: "B",
    explanation: "React identifies hook state by call order; conditional calls break the order between renders.",
    tags: ["react", "hooks"],
  },
  {
    subject: "Node.js",
    topic: "Event Loop",
    difficulty: 1800,
    question: "Which Node phase executes callbacks scheduled by setImmediate?",
    options: ["timers", "poll", "check", "close"],
    correct: "C",
    explanation: "setImmediate callbacks run in the 'check' phase, after the poll phase.",
    tags: ["node", "event-loop"],
  },
];

async function ensurePgvector() {
  await prisma.$executeRawUnsafe(`CREATE EXTENSION IF NOT EXISTS vector;`);
  // HNSW index for fast cosine nearest-neighbour search.
  await prisma.$executeRawUnsafe(
    `CREATE INDEX IF NOT EXISTS questions_embedding_hnsw
       ON questions USING hnsw (embedding vector_cosine_ops);`,
  ).catch((e) => console.warn("HNSW index skipped (table may be empty):", String(e)));
}

async function main() {
  console.log("🌱 Seeding…");
  await ensurePgvector();

  // Admin
  const adminPass = await bcrypt.hash("admin1234", 12);
  await prisma.adminUser.upsert({
    where: { email: "admin@ascent.dev" },
    update: {},
    create: {
      email: "admin@ascent.dev",
      name: "Platform Admin",
      passwordHash: adminPass,
      role: "SUPERADMIN",
    },
  });

  // Demo admin *app* user — login (userId/password) is gated to the User table,
  // so this is the account that can actually reach the /admin control plane.
  await prisma.user.upsert({
    where: { userId: "admin" },
    update: { isAdmin: true },
    create: {
      userId: "admin",
      name: "Platform Admin",
      passwordHash: adminPass,
      isAdmin: true,
      introDone: true,
    },
  });

  // Subjects + topics
  const subjectIds = new Map<string, string>();
  for (const name of SUBJECTS) {
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    const s = await prisma.subject.upsert({
      where: { name },
      update: {},
      create: { name, slug },
    });
    subjectIds.set(name, s.id);

    for (const [tName, importance, freq] of TOPICS[name] ?? []) {
      await prisma.topic.upsert({
        where: { subjectId_name: { subjectId: s.id, name: tName } },
        update: {},
        create: {
          subjectId: s.id,
          name: tName,
          importanceScore: importance,
          frequencyScore: freq,
        },
      });
    }
  }

  // Demo questions (APPROVED + random embeddings) so quizzes work offline.
  for (const d of DEMO) {
    const subjectId = subjectIds.get(d.subject)!;
    const topic = await prisma.topic.findFirst({
      where: { subjectId, name: d.topic },
    });
    if (!topic) continue;

    const exists = await prisma.question.findFirst({
      where: { question: d.question },
      select: { id: true },
    });
    if (exists) continue;

    const created = await prisma.question.create({
      data: {
        subjectId,
        topicId: topic.id,
        difficulty: d.difficulty,
        question: d.question,
        optionA: d.options[0],
        optionB: d.options[1],
        optionC: d.options[2],
        optionD: d.options[3],
        correctAnswer: d.correct,
        explanation: d.explanation,
        tags: d.tags,
        frequencyScore: topic.frequencyScore,
        sourceModel: "seed",
        status: "APPROVED",
      },
      select: { id: true },
    });

    const vec = `[${randomVec(DIM).join(",")}]`;
    await prisma.$executeRawUnsafe(
      `UPDATE questions SET embedding = $1::vector WHERE id = $2`,
      vec,
      created.id,
    );
  }

  console.log(
    `✅ Seeded ${SUBJECTS.length} subjects, demo questions, admin app-login (userId: admin / admin1234).`,
  );
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
