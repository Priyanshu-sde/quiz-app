import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ArrowUpRight, Brain, Gauge, Layers, Sparkles, Target } from "lucide-react";

const TIERS = [
  { label: "Beginner", at: 0, w: 8 },
  { label: "Developing", at: 1000, w: 30 },
  { label: "Proficient", at: 1500, w: 24 },
  { label: "Advanced", at: 2000, w: 18 },
  { label: "Expert", at: 2500, w: 10 },
  { label: "Master", at: 3000, w: 6 },
  { label: "Elite", at: 4000, w: 4 },
];

const FEATURES = [
  {
    icon: Gauge,
    title: "Elo-style rating",
    body: "Every quiz recalibrates a 0–5000 skill rating. Hard questions move you more; the curve is non-linear, so 4000+ is earned.",
  },
  {
    icon: Brain,
    title: "Adaptive selection",
    body: "Questions are chosen from your weak topics, near your level, with spaced repetition on what you missed.",
  },
  {
    icon: Sparkles,
    title: "AI-generated bank",
    body: "Claude authors questions per topic; Voyage embeddings dedupe near-identical ones before they're stored.",
  },
  {
    icon: Target,
    title: "Calibration",
    body: "Five quizzes to go from provisional to established. Watch confidence climb as your rating stabilises.",
  },
];

export default async function Home() {
  const session = await auth();
  if (session?.user) redirect("/dashboard");

  return (
    <div className="relative">
      <div className="pointer-events-none absolute inset-0 bg-grid" />

      <header className="container relative flex items-center justify-between py-6">
        <div className="flex items-center gap-2">
          <div className="grid h-8 w-8 place-items-center rounded-lg bg-primary text-primary-foreground font-display font-bold">
            A
          </div>
          <span className="font-display text-lg font-bold tracking-tight">Ascent</span>
        </div>
        <div className="flex items-center gap-3">
          <Button asChild variant="ghost" size="sm">
            <Link href="/login">Log in</Link>
          </Button>
          <Button asChild size="sm">
            <Link href="/signup">Start free</Link>
          </Button>
        </div>
      </header>

      <main className="container relative">
        <section className="mx-auto max-w-3xl pt-20 pb-16 text-center">
          <div className="animate-fade-up">
            <Badge className="mx-auto mb-6">
              <Sparkles className="size-3" /> AI-powered MCQ interview prep
            </Badge>
          </div>
          <h1
            className="animate-fade-up font-display text-5xl font-extrabold leading-[1.05] tracking-tight sm:text-7xl"
            style={{ animationDelay: "80ms" }}
          >
            Find your real
            <br />
            <span className="text-gradient">interview rating.</span>
          </h1>
          <p
            className="animate-fade-up mx-auto mt-6 max-w-xl text-lg text-muted-foreground"
            style={{ animationDelay: "160ms" }}
          >
            Continuous adaptive quizzes across DBMS, OS, Networks, System Design and
            more — scored by an Elo engine that knows the difference between lucky and
            good.
          </p>
          <div
            className="animate-fade-up mt-9 flex items-center justify-center gap-3"
            style={{ animationDelay: "240ms" }}
          >
            <Button asChild size="lg">
              <Link href="/signup">
                Take the assessment <ArrowUpRight className="size-4" />
              </Link>
            </Button>
            <Button asChild size="lg" variant="outline">
              <Link href="/login">I have an account</Link>
            </Button>
          </div>
        </section>

        {/* Rating ladder */}
        <section
          className="animate-fade-up glass mx-auto max-w-4xl rounded-3xl p-8"
          style={{ animationDelay: "320ms" }}
        >
          <div className="mb-4 flex items-end justify-between">
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Layers className="size-4 text-primary" /> The distribution
            </div>
            <span className="font-mono text-xs text-muted-foreground">0 → 5000</span>
          </div>
          <div className="flex h-40 items-end gap-1.5">
            {TIERS.map((t) => (
              <div key={t.label} className="group flex flex-1 flex-col items-center gap-2">
                <div
                  className="w-full rounded-t-md bg-gradient-to-t from-primary/20 to-primary/70 transition-all group-hover:to-primary"
                  style={{ height: `${t.w * 4}px` }}
                />
                <span className="font-mono text-[10px] text-muted-foreground">{t.at}</span>
                <span className="text-[11px] font-medium">{t.label}</span>
              </div>
            ))}
          </div>
          <p className="mt-4 text-center text-xs text-muted-foreground">
            Most people land 1000–2500. The top few percent reach 4000+.
          </p>
        </section>

        {/* Features */}
        <section className="grid gap-4 py-20 sm:grid-cols-2">
          {FEATURES.map((f, i) => (
            <div
              key={f.title}
              className="animate-fade-up glass rounded-2xl p-6 transition-colors hover:border-primary/40"
              style={{ animationDelay: `${400 + i * 80}ms` }}
            >
              <f.icon className="size-6 text-primary" />
              <h3 className="mt-4 font-display text-lg font-semibold">{f.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{f.body}</p>
            </div>
          ))}
        </section>
      </main>

      <footer className="container border-t border-border/50 py-8 text-center text-xs text-muted-foreground">
        Ascent — adaptive interview preparation. Built with Next.js, Prisma, pgvector &
        Claude.
      </footer>
    </div>
  );
}
