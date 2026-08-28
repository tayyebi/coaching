"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { Alert, Button } from "./ui";
import type { ActionState } from "@/lib/actions/booking";

type ServerAction = (prev: ActionState, formData: FormData) => Promise<ActionState>;

/**
 * A form bound to a Server Action, with its result rendered inline.
 *
 * Pages stay server components; only this wrapper is a client component, so the interactive
 * surface of the app is a handful of kilobytes rather than every page.
 */
export function ActionForm({
  action,
  children,
  className = "",
  hideMessage = false,
}: {
  action: ServerAction;
  children: React.ReactNode;
  className?: string;
  hideMessage?: boolean;
}) {
  const [state, formAction] = useActionState(action, null);

  return (
    <form action={formAction} className={className}>
      {children}
      {state && !hideMessage ? (
        <div className="mt-3">
          <Alert tone={state.ok ? "success" : "danger"}>{state.message}</Alert>
        </div>
      ) : null}
    </form>
  );
}

/** Disables itself while its form is in flight, so a double click cannot double submit. */
export function SubmitButton({
  children,
  variant = "primary",
  className = "",
  pendingLabel,
}: {
  children: React.ReactNode;
  variant?: "primary" | "secondary" | "ghost" | "danger";
  className?: string;
  pendingLabel?: string;
}) {
  const { pending } = useFormStatus();

  return (
    <Button type="submit" variant={variant} className={className} disabled={pending}>
      {pending ? (pendingLabel ?? "در حال انجام…") : children}
    </Button>
  );
}
