"use client";

import { useActionState } from "react";
import { Check } from "lucide-react";
import { assignOfficerAction, removeOfficerAction } from "@/app/admin/actions";
import { emptyFormState } from "@/lib/action-state";
import { Button } from "@/components/ui/button";

export interface OfficerRow {
  id: string;
  username: string;
  fullName: string;
  nodeName: string;
  nodeType: string;
  createdAt: string;
}

export function OfficerConsole({
  officers,
  students,
  nodes,
}: {
  officers: OfficerRow[];
  students: Array<{ id: string; fullName: string; username: string }>;
  nodes: Array<{ id: string; label: string }>;
}) {
  const [assignState, assignAction, assigning] = useActionState(assignOfficerAction, emptyFormState);
  const [removeState, removeAction, removing] = useActionState(removeOfficerAction, emptyFormState);

  return (
    <div className="space-y-5">
      <section className="rounded-card border border-border bg-surface p-4">
        <h2 className="text-h3 text-fg">Make someone an officer</h2>
        <p className="mt-1 text-small text-fg-muted">
          Officers can post to their chosen college, faculty or department at any level. They cannot post to the
          whole university.
        </p>
        <form action={assignAction} className="mt-3 space-y-3">
          <div>
            <label htmlFor="officer-user" className="text-small font-semibold text-fg">
              Student
            </label>
            <select
              id="officer-user"
              name="userId"
              required
              className="mt-1 min-h-11 w-full rounded-button border border-border bg-surface px-3 text-small text-fg"
            >
              {students.map((student) => (
                <option key={student.id} value={student.id}>
                  {student.fullName} (@{student.username})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="officer-node" className="text-small font-semibold text-fg">
              Scope
            </label>
            <select
              id="officer-node"
              name="nodeId"
              required
              className="mt-1 min-h-11 w-full rounded-button border border-border bg-surface px-3 text-small text-fg"
            >
              {nodes.map((node) => (
                <option key={node.id} value={node.id}>
                  {node.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="officer-reason" className="text-small font-semibold text-fg">
              Why?
            </label>
            <input
              id="officer-reason"
              name="reason"
              required
              minLength={3}
              maxLength={300}
              placeholder="e.g. 2026 class representative"
              className="mt-1 min-h-11 w-full rounded-button border border-border bg-surface px-3 text-small text-fg"
            />
          </div>
          {assignState.error ? <p className="text-small text-danger">{assignState.error}</p> : null}
          {assignState.ok ? (
            <p className="flex items-center gap-1 text-small font-semibold text-success">
              <Check aria-hidden="true" className="size-4" /> {assignState.message}
            </p>
          ) : null}
          <Button type="submit" disabled={assigning || students.length === 0}>
            {assigning ? "Assigning…" : "Assign officer"}
          </Button>
        </form>
      </section>

      <section className="space-y-3">
        <h2 className="text-h3 text-fg">Officers</h2>
        {officers.length === 0 ? (
          <p className="rounded-card border border-border bg-surface p-4 text-small text-fg-muted">
            No officers yet. Students cannot target specific levels until you add one.
          </p>
        ) : (
          officers.map((officer) => (
            <article key={officer.id} className="rounded-card border border-border bg-surface p-4">
              <p className="text-small font-semibold text-fg">
                {officer.fullName} <span className="font-normal text-fg-muted">@{officer.username}</span>
              </p>
              <p className="mt-1 text-tiny text-fg-muted">
                {officer.nodeType.toLowerCase()} of {officer.nodeName} · added {officer.createdAt}
              </p>
              <form action={removeAction} className="mt-3 flex flex-wrap items-end gap-2">
                <input type="hidden" name="assignmentId" value={officer.id} />
                <div className="min-w-48 flex-1">
                  <label htmlFor={`remove-reason-${officer.id}`} className="text-tiny font-semibold text-fg">
                    Why remove?
                  </label>
                  <input
                    id={`remove-reason-${officer.id}`}
                    name="reason"
                    required
                    minLength={3}
                    maxLength={300}
                    className="mt-1 min-h-11 w-full rounded-button border border-border bg-surface px-3 text-small text-fg"
                  />
                </div>
                <Button type="submit" variant="secondary" disabled={removing}>
                  Remove
                </Button>
              </form>
            </article>
          ))
        )}
        {removeState.error ? <p className="text-small text-danger">{removeState.error}</p> : null}
        {removeState.ok ? (
          <p className="flex items-center gap-1 text-small font-semibold text-success">
            <Check aria-hidden="true" className="size-4" /> {removeState.message}
          </p>
        ) : null}
      </section>
    </div>
  );
}
