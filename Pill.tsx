import { slug } from "@/lib/constants";

export function Pill({ value, kind }: { value: string; kind: "status" | "priority" | "site" }) {
  return <span className={`pill ${kind}-${slug(value)}`}>{value}</span>;
}
