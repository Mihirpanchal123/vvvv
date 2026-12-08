import { dayLabel, dayStatus } from "@/lib/client/plan-utils";
import { INGREDIENT_MAP } from "@/lib/data/ingredients";
import { RECIPE_MAP } from "@/lib/data/recipes";
import { fmtAmount } from "@/lib/domain/nutrients";
import { DIET_NAMES, NUTRIENT_META, SLOTS, type Nutrient, type UserProfile, type WeekPlan } from "@/lib/domain/types";
import { mealNutrients } from "@/lib/engine/evaluate";
import { keyNutrients } from "@/lib/engine/explain";
import { buildGroceryList, type GroceryList } from "@/lib/grocery/build";
import {
  CKD_STAGE_LABELS,
  DEFAULT_REFLUX_TRIGGERS,
  DIVERTICULAR_PHASE_LABELS,
  IBD_PHASE_LABELS,
  IBD_TYPE_LABELS,
  REFLUX_TRIGGER_LABELS,
} from "@/lib/rules/profiles";

/**
 * Plain tables describing a plan, shared by the PDF and CSV exports so both always contain the same numbers.
 * Everything here is pure (no DOM), so it can be unit-tested.
 */

export const SLOT_LABELS = { breakfast: "Breakfast", lunch: "Lunch", dinner: "Dinner", snack: "Snack" } as const;

const STATUS_LABELS = { ok: "All limits met", warn: "Target missed", danger: "Limit exceeded" } as const;

export interface ExportInput {
  profile: UserProfile;
  plan: WeekPlan;
  /** Ingredient ids the user already has (moved to "check your pantry"). */
  pantry?: string[];
}

/** "medplate-meal-plan-2026-12-08" style file name stem. */
export function fileStem(kind: string, plan: Pick<WeekPlan, "createdAt">) {
  return `medplate-${kind}-${plan.createdAt.slice(0, 10)}`;
}

export function exportNutrients(plan: WeekPlan): Nutrient[] {
  return keyNutrients(plan.rulesSnapshot);
}

/** The user's diets and the options chosen for each, as label/value pairs. */
export function profileSummary(profile: UserProfile): [string, string][] {
  const rows: [string, string][] = [["Diets", profile.diets.map((d) => DIET_NAMES[d]).join(", ") || "General healthy eating"]];
  if (profile.ckdStage) rows.push(["CKD", CKD_STAGE_LABELS[profile.ckdStage]]);
  if (profile.fodmapPhase) rows.push(["FODMAP phase", profile.fodmapPhase]);
  if (profile.diets.includes("ibd")) {
    rows.push([
      "IBD",
      `${IBD_TYPE_LABELS[profile.ibdType ?? "crohns"]}, ${IBD_PHASE_LABELS[profile.ibdPhase ?? "remission"].toLowerCase()}${profile.ibdStricture ? ", with stricture" : ""}`,
    ]);
  }
  if (profile.diets.includes("reflux")) {
    rows.push(["Reflux triggers avoided", (profile.refluxTriggers ?? DEFAULT_REFLUX_TRIGGERS).map((t) => REFLUX_TRIGGER_LABELS[t]).join(", ") || "none"]);
  }
  if (profile.diets.includes("diverticular")) rows.push(["Diverticular phase", DIVERTICULAR_PHASE_LABELS[profile.diverticularPhase ?? "longterm"]]);
  rows.push(
    ["Age / sex", `${profile.age} / ${profile.sex}`],
    ["Height / weight", `${profile.heightCm} cm / ${profile.weightKg} kg`],
    ["Allergies", profile.allergies.join(", ") || "none"],
    ["People cooked for", String(profile.householdSize)],
  );
  return rows;
}

/** Limits as rows: When, Nutrient, Limit, Target or limit, Why. */
export function limitRows(plan: WeekPlan): string[][] {
  return plan.rulesSnapshot.limits.map((l) => [
    l.scope === "day" ? "Per day" : SLOT_LABELS[l.scope],
    NUTRIENT_META[l.nutrient].label,
    `${l.op === "max" ? "≤" : "≥"} ${fmtAmount(l.value, l.nutrient)}`,
    l.hard ? "Limit" : "Target",
    l.reason,
  ]);
}

/** One row per planned meal, with its nutrients at the planned portion. */
export function mealRows(plan: WeekPlan): { header: string[]; rows: string[][] } {
  const nutrients = exportNutrients(plan);
  const header = ["Day", "Meal", "Recipe", "Portion", ...nutrients.map((n) => `${NUTRIENT_META[n].label} (${NUTRIENT_META[n].unit})`)];
  const rows: string[][] = [];
  for (const day of plan.days) {
    const meals = [...day.meals].sort((a, b) => SLOTS.indexOf(a.slot) - SLOTS.indexOf(b.slot));
    for (const meal of meals) {
      const amounts = mealNutrients(meal);
      rows.push([
        dayLabel(plan, day.day, "long"),
        SLOT_LABELS[meal.slot],
        RECIPE_MAP.get(meal.recipeId)?.title ?? meal.recipeId,
        `${meal.portion}×`,
        ...nutrients.map((n) => String(round(amounts[n], n))),
      ]);
    }
  }
  return { header, rows };
}

/** Daily totals, one row per day plus the weekly average. */
export function dailyTotalRows(plan: WeekPlan): { header: string[]; rows: string[][] } {
  const nutrients = exportNutrients(plan);
  const header = ["Day", ...nutrients.map((n) => `${NUTRIENT_META[n].label} (${NUTRIENT_META[n].unit})`), "Status"];
  const rows = plan.days.map((d) => [dayLabel(plan, d.day, "long"), ...nutrients.map((n) => String(round(d.totals[n], n))), STATUS_LABELS[dayStatus(d)]]);
  const avg = (n: Nutrient) => plan.days.reduce((s, d) => s + d.totals[n], 0) / Math.max(plan.days.length, 1);
  rows.push(["Average", ...nutrients.map((n) => String(round(avg(n), n))), ""]);
  return { header, rows };
}

export interface RecipeCard {
  title: string;
  prepMin: number;
  portions: string;
  ingredients: string[];
  steps: string[];
}

/** Every recipe in the plan, once, with per-serving ingredient amounts and method. */
export function recipeCards(plan: WeekPlan): RecipeCard[] {
  const portions = new Map<string, Set<number>>();
  for (const meal of plan.days.flatMap((d) => d.meals)) {
    portions.set(meal.recipeId, (portions.get(meal.recipeId) ?? new Set()).add(meal.portion));
  }
  return [...portions]
    .map(([id, ps]) => ({ recipe: RECIPE_MAP.get(id), ps }))
    .filter((x): x is { recipe: NonNullable<typeof x.recipe>; ps: Set<number> } => !!x.recipe)
    .sort((a, b) => a.recipe.title.localeCompare(b.recipe.title))
    .map(({ recipe, ps }) => ({
      title: recipe.title,
      prepMin: recipe.prepMin,
      portions: [...ps].sort().map((p) => `${p}×`).join(", "),
      ingredients: recipe.ingredients.map((l) => {
        const g = l.g / recipe.servings;
        const name = INGREDIENT_MAP.get(l.id)?.name ?? l.id;
        return `${g >= 10 ? Math.round(g) : Math.round(g * 10) / 10} g ${name}${l.note ? ` (${l.note})` : ""}`;
      }),
      steps: recipe.steps,
    }));
}

export function weekGroceryList({ profile, plan, pantry }: ExportInput): GroceryList {
  return buildGroceryList({ meals: plan.days.flatMap((d) => d.meals), householdSize: profile.householdSize, diets: profile.diets, pantry });
}

/** Grocery list as rows: Aisle, Item, Buy, Grams, Notes, Used in. Pantry items come last. */
export function groceryRows(list: GroceryList): { header: string[]; rows: string[][] } {
  const header = ["Aisle", "Item", "Buy", "Grams", "Notes", "Used in"];
  const rows = list.sections.flatMap((s) => s.items.map((i) => [s.label, i.name, i.buy, String(i.grams), i.notes.join(" "), i.usedIn.join("; ")]));
  for (const i of list.pantryCheck) rows.push(["Check your pantry", i.name, i.buy, String(i.grams), i.notes.join(" "), i.usedIn.join("; ")]);
  return { header, rows };
}

function round(v: number, n: Nutrient) {
  return NUTRIENT_META[n].unit === "g" && v < 10 ? Math.round(v * 10) / 10 : Math.round(v);
}
