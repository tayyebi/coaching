"use client";

import { useFormStatus } from "react-dom";
import type { ComponentProps } from "react";
import { Button } from "@/components/ui";

/**
 * A submit button that disables itself and swaps in a pending label the instant its form is
 * submitted. `useFormStatus` only reports the status of the nearest enclosing <form>, which is
 * why this has to be a client component even though the pages using it are otherwise server
 * components — the surrounding form and server action are untouched.
 */
export function SubmitButton({
  children,
  pendingText,
  ...props
}: ComponentProps<typeof Button> & { pendingText: string }) {
  const { pending } = useFormStatus();

  return (
    <Button {...props} type="submit" disabled={pending} aria-busy={pending}>
      {pending ? (
        <>
          <svg
            className="size-4 animate-spin"
            viewBox="0 0 24 24"
            fill="none"
            aria-hidden="true"
          >
            <circle
              className="opacity-25"
              cx="12"
              cy="12"
              r="10"
              stroke="currentColor"
              strokeWidth="4"
            />
            <path
              className="opacity-75"
              fill="currentColor"
              d="M4 12a8 8 0 0 1 8-8v4a4 4 0 0 0-4 4H4z"
            />
          </svg>
          {pendingText}
        </>
      ) : (
        children
      )}
    </Button>
  );
}
