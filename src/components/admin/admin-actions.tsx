"use client";

import { useState, useTransition } from "react";
import {
  generateTopicsAction,
  generateQuestionsAction,
  regradeQuestionsAction,
  reviewQuestionAction,
  approveAllAction,
  scanTopicsAction,
} from "@/server/actions/admin.actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Check, CheckCheck, Network, Scale, Sparkles, Wand2, X } from "lucide-react";

export function GenerateTopicsButton({ subjectId }: { subjectId: string }) {
  const [pending, start] = useTransition();
  const [done, setDone] = useState(false);
  return (
    <Button
      size="sm"
      variant="outline"
      disabled={pending || done}
      onClick={() =>
        start(async () => {
          await generateTopicsAction(subjectId);
          setDone(true);
        })
      }
    >
      <Sparkles className="size-4" />
      {pending ? "Queuing…" : done ? "Queued ✓" : "Discover topics"}
    </Button>
  );
}

export function GenerateQuestionsForm({
  subjects,
}: {
  subjects: { id: string; name: string }[];
}) {
  const [pending, start] = useTransition();
  const [mode, setMode] = useState<"GLOBAL" | "SUBJECT">("GLOBAL");
  const [subjectId, setSubjectId] = useState(subjects[0]?.id ?? "");
  const [requested, setRequested] = useState(20);
  const [minD, setMinD] = useState(900);
  const [maxD, setMaxD] = useState(2500);
  const [msg, setMsg] = useState("");

  return (
    <div className="flex flex-wrap items-end gap-3">
      <div className="flex rounded-lg border border-border p-1">
        {(["GLOBAL", "SUBJECT"] as const).map((m) => (
          <button
            key={m}
            onClick={() => setMode(m)}
            className={`rounded-md px-3 py-1 text-sm transition-colors ${
              mode === m ? "bg-primary text-primary-foreground" : "text-muted-foreground"
            }`}
          >
            {m === "GLOBAL" ? "Global" : "By subject"}
          </button>
        ))}
      </div>

      {mode === "SUBJECT" && (
        <select
          value={subjectId}
          onChange={(e) => setSubjectId(e.target.value)}
          className="h-11 rounded-lg border border-input bg-secondary/40 px-3 text-sm"
        >
          {subjects.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      )}

      <label className="flex flex-col gap-1 text-xs text-muted-foreground">
        Count
        <Input
          type="number"
          min={1}
          max={500}
          value={requested}
          onChange={(e) => setRequested(Number(e.target.value))}
          className="w-24"
        />
      </label>

      <label className="flex flex-col gap-1 text-xs text-muted-foreground">
        Min difficulty
        <Input
          type="number"
          min={600}
          max={3200}
          step={50}
          value={minD}
          onChange={(e) => setMinD(Number(e.target.value))}
          className="w-28"
        />
      </label>

      <label className="flex flex-col gap-1 text-xs text-muted-foreground">
        Max difficulty
        <Input
          type="number"
          min={600}
          max={3200}
          step={50}
          value={maxD}
          onChange={(e) => setMaxD(Number(e.target.value))}
          className="w-28"
        />
      </label>

      <Button
        disabled={pending || minD > maxD}
        onClick={() =>
          start(async () => {
            await generateQuestionsAction({
              mode,
              subjectId: mode === "SUBJECT" ? subjectId : null,
              requested,
              minDifficulty: minD,
              maxDifficulty: maxD,
            });
            setMsg(`Queued ${requested} (${mode.toLowerCase()}, diff ${minD}–${maxD})`);
          })
        }
      >
        <Wand2 className="size-4" />
        {pending ? "Queuing…" : "Generate"}
      </Button>
      {msg && <span className="text-sm text-success">{msg}</span>}
    </div>
  );
}

export function ScanTopicsButton({
  scope,
  subjectId,
  label,
}: {
  scope: "GLOBAL" | "SUBJECT";
  subjectId?: string;
  label: string;
}) {
  const [pending, start] = useTransition();
  const [done, setDone] = useState(false);

  if (done) {
    return <span className="text-sm font-medium text-success">Scan queued ✓</span>;
  }
  return (
    <Button
      size="sm"
      variant="outline"
      disabled={pending}
      onClick={() =>
        start(async () => {
          await scanTopicsAction({ scope, subjectId: subjectId ?? null });
          setDone(true);
        })
      }
    >
      <Network className="size-4" />
      {pending ? "Queuing…" : label}
    </Button>
  );
}

export function RegradeQuestionsButton({
  subjectId,
  scopeLabel,
}: {
  subjectId?: string;
  scopeLabel: string;
}) {
  const [pending, start] = useTransition();
  const [armed, setArmed] = useState(false);
  const [done, setDone] = useState(false);

  if (done) {
    return <span className="text-sm font-medium text-success">Re-grade queued ✓</span>;
  }

  return (
    <div className="flex items-center gap-2">
      {armed && (
        <span className="text-xs text-muted-foreground">
          Re-grade difficulty of all {scopeLabel}? (one AI call per question)
        </span>
      )}
      <Button
        size="sm"
        variant={armed ? "default" : "outline"}
        disabled={pending}
        onClick={() => {
          if (!armed) {
            setArmed(true);
            return;
          }
          start(async () => {
            await regradeQuestionsAction({ subjectId: subjectId || null });
            setDone(true);
            setArmed(false);
          });
        }}
      >
        <Scale className="size-4" />
        {pending ? "Queuing…" : armed ? "Confirm re-grade" : "Re-grade difficulty"}
      </Button>
      {armed && !pending && (
        <Button size="sm" variant="ghost" onClick={() => setArmed(false)}>
          Cancel
        </Button>
      )}
    </div>
  );
}

export function ApproveAllButton({
  filter,
  pendingCount,
}: {
  filter: { subjectId?: string; q?: string; minD?: number; maxD?: number };
  pendingCount: number;
}) {
  const [pending, start] = useTransition();
  const [armed, setArmed] = useState(false);
  const [done, setDone] = useState<number | null>(null);

  if (pendingCount === 0) return null;

  if (done !== null) {
    return <span className="text-sm font-medium text-success">Approved {done} ✓</span>;
  }

  return (
    <div className="flex items-center gap-2">
      {armed && (
        <span className="text-xs text-muted-foreground">
          Approve all {pendingCount} pending in this filter?
        </span>
      )}
      <Button
        size="sm"
        variant={armed ? "default" : "outline"}
        disabled={pending}
        onClick={() => {
          if (!armed) {
            setArmed(true);
            return;
          }
          start(async () => {
            const r = await approveAllAction(filter);
            setDone(r.count);
            setArmed(false);
          });
        }}
      >
        <CheckCheck className="size-4" />
        {pending ? "Approving…" : armed ? "Confirm" : `Approve all (${pendingCount})`}
      </Button>
      {armed && !pending && (
        <Button size="sm" variant="ghost" onClick={() => setArmed(false)}>
          Cancel
        </Button>
      )}
    </div>
  );
}

export function ReviewButtons({ questionId }: { questionId: string }) {
  const [pending, start] = useTransition();
  const [decided, setDecided] = useState<"APPROVED" | "REJECTED" | null>(null);

  const act = (d: "APPROVED" | "REJECTED") =>
    start(async () => {
      await reviewQuestionAction(questionId, d);
      setDecided(d);
    });

  if (decided) {
    return (
      <span className={`text-xs font-mono ${decided === "APPROVED" ? "text-success" : "text-destructive"}`}>
        {decided}
      </span>
    );
  }
  return (
    <div className="flex gap-2">
      <Button size="sm" variant="outline" disabled={pending} onClick={() => act("APPROVED")}>
        <Check className="size-4 text-success" />
      </Button>
      <Button size="sm" variant="outline" disabled={pending} onClick={() => act("REJECTED")}>
        <X className="size-4 text-destructive" />
      </Button>
    </div>
  );
}
