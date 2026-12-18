"use client";

import { useFormStatus } from "react-dom";

export function SubmitButton({ children, pendingText, className }: { children: React.ReactNode; pendingText?: string; className?: string }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className={className ?? "button primary"} disabled={pending}>
      {pending ? pendingText ?? "Saving…" : children}
    </button>
  );
}
