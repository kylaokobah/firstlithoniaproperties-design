import { addDays, iso } from "./dates";
import type { Recurrence } from "./portfolio-types";

export type DueStatus =
  | "completed"
  | "cancelled"
  | "not_applicable"
  | "no_date"
  | "overdue"
  | "due_today"
  | "due_soon"
  | "upcoming";
export function dueStatus(
  record: { status: string; due_date: string | null },
  today = iso(new Date()),
): DueStatus {
  if (
    record.status === "completed" ||
    record.status === "cancelled" ||
    record.status === "not_applicable"
  )
    return record.status;
  if (!record.due_date) return "no_date";
  if (record.due_date < today) return "overdue";
  if (record.due_date === today) return "due_today";
  return record.due_date <= addDays(today, 30) ? "due_soon" : "upcoming";
}
export function nextDueDate(
  value: string,
  recurrence: Recurrence,
): string | null {
  if (recurrence === "none") return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const parsed = new Date(`${value}T12:00:00Z`);
  if (
    !Number.isFinite(parsed.getTime()) ||
    parsed.toISOString().slice(0, 10) !== value
  )
    return null;
  const months = { monthly: 1, quarterly: 3, annual: 12 }[recurrence];
  const target = new Date(
    Date.UTC(parsed.getUTCFullYear(), parsed.getUTCMonth() + months, 1, 12),
  );
  const lastDay = new Date(
    Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0, 12),
  ).getUTCDate();
  target.setUTCDate(Math.min(parsed.getUTCDate(), lastDay));
  return target.toISOString().slice(0, 10);
}
export function knownTotal(values: Array<number | null>): {
  total: number;
  known: number;
  missing: number;
} {
  const known = values.filter(
    (v): v is number => typeof v === "number" && Number.isFinite(v),
  );
  return {
    total: Math.round(known.reduce((sum, v) => sum + v, 0) * 100) / 100,
    known: known.length,
    missing: values.length - known.length,
  };
}
