"use client";

import { useActionState } from "react";
import { createSubjectAction } from "@/server/actions/admin.actions";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Plus } from "lucide-react";

export function SubjectForm() {
  const [state, action, pending] = useActionState(createSubjectAction, {} as { error?: string; ok?: boolean });
  return (
    <form action={action} className="flex flex-col gap-2 sm:flex-row">
      <Input name="name" placeholder="Subject name (e.g. Kubernetes)" required className="sm:flex-1" />
      <Input name="description" placeholder="Optional description" className="sm:flex-1" />
      <Button type="submit" disabled={pending}>
        <Plus className="size-4" /> {pending ? "Adding…" : "Add subject"}
      </Button>
      {state?.error && <p className="text-sm text-destructive">{state.error}</p>}
    </form>
  );
}
