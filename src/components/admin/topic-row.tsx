"use client";

import { useState, useTransition } from "react";
import {
  moveTopicAction,
  mergeTopicAction,
  renameTopicAction,
} from "@/server/actions/admin.actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { Check, GitMerge, MoveRight, Pencil, X } from "lucide-react";

export interface SubjectWithTopics {
  id: string;
  name: string;
  topics: { id: string; name: string }[];
}

export function TopicRow({
  topic,
  subjects,
}: {
  topic: { id: string; name: string; subjectId: string; frequencyScore: number; questionCount: number };
  subjects: SubjectWithTopics[];
}) {
  const [pending, start] = useTransition();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(topic.name);
  const [error, setError] = useState("");

  const otherSubjects = subjects.filter((s) => s.id !== topic.subjectId);

  function run(fn: () => Promise<{ ok?: boolean; error?: string }>) {
    setError("");
    start(async () => {
      const r = await fn();
      if (r?.error) setError(r.error);
      else setEditing(false);
    });
  }

  return (
    <div className="rounded-lg border border-border/50 bg-secondary/20 px-3 py-2">
      <div className="flex items-center gap-3">
        {editing ? (
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="h-8 flex-1"
            autoFocus
          />
        ) : (
          <span className="flex-1 truncate text-sm">{topic.name}</span>
        )}

        <div className="hidden w-24 sm:block">
          <div className="mb-0.5 flex justify-between text-[10px] text-muted-foreground">
            <span>freq</span>
            <span className="font-mono">{topic.frequencyScore}</span>
          </div>
          <Progress value={topic.frequencyScore} />
        </div>
        <Badge variant="muted">{topic.questionCount} Q</Badge>

        {editing ? (
          <div className="flex gap-1">
            <Button
              size="sm"
              variant="outline"
              disabled={pending || name.trim() === topic.name}
              onClick={() => run(() => renameTopicAction(topic.id, name))}
            >
              <Check className="size-4 text-success" />
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={pending}
              onClick={() => {
                setName(topic.name);
                setEditing(false);
                setError("");
              }}
            >
              <X className="size-4" />
            </Button>
          </div>
        ) : (
          <div className="flex items-center gap-1">
            {/* Move to another subject */}
            <label className="relative" title="Move to subject">
              <select
                className="h-8 w-8 cursor-pointer appearance-none rounded-md border border-input bg-secondary/40 text-transparent"
                value=""
                disabled={pending || otherSubjects.length === 0}
                onChange={(e) => e.target.value && run(() => moveTopicAction(topic.id, e.target.value))}
              >
                <option value="">Move…</option>
                {otherSubjects.map((s) => (
                  <option key={s.id} value={s.id} className="text-foreground">
                    {s.name}
                  </option>
                ))}
              </select>
              <MoveRight className="pointer-events-none absolute inset-0 m-auto size-4 text-muted-foreground" />
            </label>

            {/* Merge into another topic */}
            <label className="relative" title="Merge into topic">
              <select
                className="h-8 w-8 cursor-pointer appearance-none rounded-md border border-input bg-secondary/40 text-transparent"
                value=""
                disabled={pending}
                onChange={(e) => e.target.value && run(() => mergeTopicAction(topic.id, e.target.value))}
              >
                <option value="">Merge…</option>
                {subjects.map((s) => (
                  <optgroup key={s.id} label={s.name}>
                    {s.topics
                      .filter((t) => t.id !== topic.id)
                      .map((t) => (
                        <option key={t.id} value={t.id} className="text-foreground">
                          {t.name}
                        </option>
                      ))}
                  </optgroup>
                ))}
              </select>
              <GitMerge className="pointer-events-none absolute inset-0 m-auto size-4 text-muted-foreground" />
            </label>

            <Button size="sm" variant="ghost" disabled={pending} onClick={() => setEditing(true)}>
              <Pencil className="size-4" />
            </Button>
          </div>
        )}
      </div>
      {error && <p className="mt-1 text-xs text-destructive">{error}</p>}
    </div>
  );
}
