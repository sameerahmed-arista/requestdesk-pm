"use client";

import type { InputHTMLAttributes } from "react";

/** A date field that saves when you pick a date. */
export function AutoSubmitDate(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input type="date" {...props} onChange={(e) => e.currentTarget.form?.requestSubmit()} />;
}
