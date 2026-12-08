import type { GroceryList } from "@/lib/grocery/build";
import { dailyTotalRows, groceryRows, mealRows } from "./data";
import type { WeekPlan } from "@/lib/domain/types";

/** Quote a CSV cell (RFC 4180). Cells that look like formulas are prefixed so spreadsheets don't run them. */
function cell(v: string) {
  const safe = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function toCsv(header: string[], rows: string[][]) {
  // BOM so Excel opens UTF-8 (×, ≤, accents) correctly; CRLF line endings per RFC 4180.
  return "﻿" + [header, ...rows].map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
}

/** Meals for the week, then a blank line and the daily totals. */
export function mealPlanCsv(plan: WeekPlan) {
  const meals = mealRows(plan);
  const totals = dailyTotalRows(plan);
  return toCsv(meals.header, meals.rows) + "\r\n" + toCsv(totals.header, totals.rows).slice(1);
}

export function groceryCsv(list: GroceryList) {
  const g = groceryRows(list);
  return toCsv(g.header, g.rows);
}
