import { describe, expect, it } from "vitest";
import { groceryCsv, mealPlanCsv, toCsv } from "@/lib/export/csv";
import { dailyTotalRows, mealRows, profileSummary, recipeCards, weekGroceryList } from "@/lib/export/data";
import { pdfText } from "@/lib/export/pdf";
import { generateWeekPlan } from "@/lib/engine/solve";
import { resolveRules } from "@/lib/rules/resolve";
import { profile } from "./fixtures";

const p = profile({ diets: ["ibd", "celiac"], ibdPhase: "flare", householdSize: 2 });
const plan = generateWeekPlan(resolveRules(p), { seed: 3 });

describe("plan export", () => {
  it("lists every planned meal once, in slot order", () => {
    const { header, rows } = mealRows(plan);
    expect(rows).toHaveLength(plan.days.reduce((s, d) => s + d.meals.length, 0));
    expect(rows.slice(0, 4).map((r) => r[1])).toEqual(["Breakfast", "Lunch", "Dinner", "Snack"]);
    expect(header).toContain("Fibre (g)");
  });

  it("adds a weekly average after the daily totals", () => {
    const { rows } = dailyTotalRows(plan);
    expect(rows).toHaveLength(8);
    expect(rows[7][0]).toBe("Average");
  });

  it("describes the user's gut conditions", () => {
    const summary = Object.fromEntries(profileSummary(p));
    expect(summary.Diets).toMatch(/Crohn's.*Coeliac/);
    expect(summary.IBD).toMatch(/flare/);
  });

  it("includes each recipe once with per-serving ingredients and steps", () => {
    const cards = recipeCards(plan);
    const ids = new Set(plan.days.flatMap((d) => d.meals.map((m) => m.recipeId)));
    expect(cards).toHaveLength(ids.size);
    for (const c of cards) {
      expect(c.ingredients.length).toBeGreaterThan(0);
      expect(c.steps.length).toBeGreaterThan(0);
    }
  });

  it("writes CSV that Excel opens correctly and can't run formulas", () => {
    expect(toCsv(["a", "b"], [["x,y", 'say "hi"'], ["=SUM(A1)", "ok"]])).toBe('﻿a,b\r\n"x,y","say ""hi"""\r\n\'=SUM(A1),ok\r\n');
    const csv = mealPlanCsv(plan);
    expect(csv.startsWith("﻿Day,Meal,Recipe,Portion")).toBe(true);
    expect(csv.split("﻿")).toHaveLength(2);
    expect(csv).toMatch(/\r\nDay,Energy \(kcal\)/);
  });

  it("exports the grocery list with coeliac label tips", () => {
    const csv = groceryCsv(weekGroceryList({ profile: p, plan }));
    expect(csv.startsWith("﻿Aisle,Item,Buy,Grams,Notes,Used in")).toBe(true);
    expect(csv).not.toMatch(/Wheat pasta|Whole-wheat bread/);
  });
});

describe("pdfText", () => {
  it("replaces symbols the built-in PDF font can't draw", () => {
    expect(pdfText("≤ 15 g – fibre ≥ 25 “ok” PO₄ ☐")).toBe('<= 15 g - fibre >= 25 "ok" PO4 [ ]');
    expect(pdfText("Crohn’s 1.5× café")).toBe("Crohn's 1.5× café");
  });
});

describe("PDF export", () => {
  it("builds a multi-page PDF with every section", async () => {
    const { buildPlanPdf } = await import("@/lib/export/pdf");
    const doc = await buildPlanPdf({ profile: p, plan });
    expect(doc.getNumberOfPages()).toBeGreaterThan(3);
    const raw = doc.output();
    for (const s of ["Your diet", "Limits this plan respects", "Meals for the week", "Daily totals", "Recipes", "Grocery list"]) expect(raw).toContain(s);
  });
});
