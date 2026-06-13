"use client";

import { useState, useTransition } from "react";
import {
  applyReorgProposalAction,
  rejectReorgProposalAction,
  applyAllReorgAction,
} from "@/server/actions/admin.actions";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ArrowRight, Check, GitMerge, Plus, X } from "lucide-react";

export interface ProposalView {
  id: string;
  kind: "MOVE" | "MERGE" | "CREATE";
  label: string;
  reasoning: string;
}

const KIND_META: Record<ProposalView["kind"], { icon: React.ReactNode; tone: "default" | "warning" | "success" }> = {
  MOVE: { icon: <ArrowRight className="size-3" />, tone: "default" },
  MERGE: { icon: <GitMerge className="size-3" />, tone: "warning" },
  CREATE: { icon: <Plus className="size-3" />, tone: "success" },
};

export function ReorgReview({
  jobId,
  proposals,
}: {
  jobId: string;
  proposals: ProposalView[];
}) {
  const [items, setItems] = useState(proposals);
  const [pending, start] = useTransition();
  const [error, setError] = useState("");

  if (items.length === 0) return null;

  const remove = (id: string) => setItems((xs) => xs.filter((x) => x.id !== id));

  function apply(id: string) {
    setError("");
    start(async () => {
      const r = await applyReorgProposalAction(id);
      if (r && "error" in r && r.error) setError(r.error);
      else remove(id);
    });
  }
  function reject(id: string) {
    start(async () => {
      await rejectReorgProposalAction(id);
      remove(id);
    });
  }
  function applyAll() {
    setError("");
    start(async () => {
      const r = await applyAllReorgAction(jobId);
      setItems([]);
      if (r.skipped) setError(`Applied ${r.applied}, skipped ${r.skipped} (no longer applicable).`);
    });
  }

  return (
    <Card className="border-primary/40">
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <CardTitle className="flex items-center gap-2">
            Proposed changes <Badge>{items.length}</Badge>
          </CardTitle>
          <Button size="sm" disabled={pending} onClick={applyAll}>
            <Check className="size-4" /> Apply all
          </Button>
        </div>
        {error && <p className="text-sm text-destructive">{error}</p>}
      </CardHeader>
      <CardContent className="space-y-2">
        {items.map((p) => {
          const meta = KIND_META[p.kind];
          return (
            <div
              key={p.id}
              className="flex items-start gap-3 rounded-lg border border-border/60 bg-secondary/20 p-3"
            >
              <Badge variant={meta.tone} className="mt-0.5">
                {meta.icon} {p.kind}
              </Badge>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">{p.label}</p>
                <p className="mt-0.5 text-xs text-muted-foreground">{p.reasoning}</p>
              </div>
              <div className="flex shrink-0 gap-1">
                <Button size="sm" variant="outline" disabled={pending} onClick={() => apply(p.id)}>
                  <Check className="size-4 text-success" />
                </Button>
                <Button size="sm" variant="outline" disabled={pending} onClick={() => reject(p.id)}>
                  <X className="size-4 text-destructive" />
                </Button>
              </div>
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
}
