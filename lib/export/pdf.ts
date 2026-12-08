import type { jsPDF } from "jspdf";
import { FODMAP_LABELS } from "@/lib/domain/types";
import type { GroceryList } from "@/lib/grocery/build";
import {
  dailyTotalRows,
  groceryRows,
  limitRows,
  mealRows,
  profileSummary,
  recipeCards,
  weekGroceryList,
  type ExportInput,
} from "./data";

/**
 * PDF exports, built in the browser with jsPDF. The library (~350 kB) is loaded only when the user clicks
 * Download, so it never slows down page loads.
 */

const BRAND: [number, number, number] = [15, 118, 110];
const MARGIN = 40;

/**
 * jsPDF's built-in Helvetica only covers the WinAnsi character set. Map the symbols the app uses to safe
 * equivalents and drop anything else outside Latin-1 so text never renders as garbage.
 */
export function pdfText(s: string): string {
  return s
    .replace(/≤/g, "<=")
    .replace(/≥/g, ">=")
    .replace(/[–—]/g, "-")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/…/g, "...")
    .replace(/[₀-₉]/g, (c) => String(c.charCodeAt(0) - 0x2080))
    .replace(/☐/g, "[ ]")
    .replace(/[^\x00-\xFF]/g, "");
}

const clean = (rows: string[][]) => rows.map((r) => r.map(pdfText));

async function loadPdf() {
  const [{ jsPDF }, { autoTable }] = await Promise.all([import("jspdf"), import("jspdf-autotable")]);
  return { jsPDF, autoTable };
}

type AutoTable = Awaited<ReturnType<typeof loadPdf>>["autoTable"];

/** Small writer that tracks the cursor and starts new pages when needed. */
class Writer {
  y = MARGIN;
  constructor(readonly doc: jsPDF, private readonly autoTable: AutoTable) {}

  get width() {
    return this.doc.internal.pageSize.getWidth() - MARGIN * 2;
  }

  ensure(space: number) {
    if (this.y + space > this.doc.internal.pageSize.getHeight() - MARGIN) {
      this.doc.addPage();
      this.y = MARGIN;
    }
  }

  title(text: string, sub?: string) {
    this.doc.setFont("helvetica", "bold").setFontSize(20).setTextColor(...BRAND);
    this.doc.text(pdfText(text), MARGIN, this.y + 14);
    this.y += 24;
    if (sub) {
      this.doc.setFont("helvetica", "normal").setFontSize(10).setTextColor(100);
      this.doc.text(pdfText(sub), MARGIN, this.y + 8);
      this.y += 18;
    }
  }

  heading(text: string, newPage = false) {
    if (newPage) {
      this.doc.addPage();
      this.y = MARGIN;
    } else {
      this.ensure(60);
      this.y += 10;
    }
    this.doc.setFont("helvetica", "bold").setFontSize(14).setTextColor(...BRAND);
    this.doc.text(pdfText(text), MARGIN, this.y + 10);
    this.y += 20;
  }

  paragraph(text: string, opts: { size?: number; bold?: boolean; color?: number; indent?: number } = {}) {
    const size = opts.size ?? 10;
    this.doc.setFont("helvetica", opts.bold ? "bold" : "normal").setFontSize(size).setTextColor(opts.color ?? 30);
    const lines: string[] = this.doc.splitTextToSize(pdfText(text), this.width - (opts.indent ?? 0));
    for (const line of lines) {
      this.ensure(size + 4);
      this.doc.text(line, MARGIN + (opts.indent ?? 0), this.y + size);
      this.y += size + 3;
    }
  }

  bullets(items: string[], opts: { size?: number; numbered?: boolean } = {}) {
    items.forEach((item, i) => this.paragraph(`${opts.numbered ? `${i + 1}.` : "-"} ${item}`, { size: opts.size ?? 9, indent: 8 }));
  }

  table(head: string[], body: string[][], opts: { fontSize?: number; showHead?: boolean; columnStyles?: Record<number, { cellWidth?: number | "auto" | "wrap" }> } = {}) {
    this.autoTable(this.doc, {
      head: [head.map(pdfText)],
      body: clean(body),
      startY: this.y + 4,
      margin: { left: MARGIN, right: MARGIN },
      styles: { fontSize: opts.fontSize ?? 8, cellPadding: 3, overflow: "linebreak" },
      headStyles: { fillColor: BRAND, textColor: 255 },
      alternateRowStyles: { fillColor: [245, 247, 247] },
      columnStyles: opts.columnStyles,
      showHead: opts.showHead === false ? "never" : "everyPage",
    });
    // autoTable records where it finished on the document.
    this.y = ((this.doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? this.y) + 10;
  }

  footer() {
    const pages = this.doc.getNumberOfPages();
    for (let i = 1; i <= pages; i++) {
      this.doc.setPage(i);
      this.doc.setFont("helvetica", "normal").setFontSize(8).setTextColor(130);
      const h = this.doc.internal.pageSize.getHeight();
      this.doc.text("MedPlate - a planning tool, not medical advice. Check limits with your care team.", MARGIN, h - 20);
      this.doc.text(`Page ${i} of ${pages}`, this.doc.internal.pageSize.getWidth() - MARGIN, h - 20, { align: "right" });
    }
  }
}

function groceryTable(w: Writer, list: GroceryList) {
  const g = groceryRows(list);
  w.table(["", ...g.header.slice(0, 5)], g.rows.map((r) => ["[ ]", ...r.slice(0, 5)]), {
    columnStyles: { 0: { cellWidth: 22 }, 5: { cellWidth: 150 } },
  });
}

/** Full plan: diet summary, limits, meals, daily totals, recipes and grocery list. */
export async function buildPlanPdf(input: ExportInput): Promise<jsPDF> {
  const { jsPDF, autoTable } = await loadPdf();
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const w = new Writer(doc, autoTable);
  const { profile, plan } = input;
  const rules = plan.rulesSnapshot;

  w.title("Your MedPlate meal plan", `7 days from ${new Date(plan.createdAt).toLocaleDateString("en-US", { dateStyle: "long" })} · ${rules.energyTarget.toLocaleString("en-US")} kcal/day target`);

  w.heading("Your diet");
  w.table(["", ""], profileSummary(profile), { fontSize: 9, showHead: false, columnStyles: { 0: { cellWidth: 140 } } });
  if (rules.fodmapRestricted.length) w.paragraph(`FODMAP groups kept low: ${rules.fodmapRestricted.map((g) => FODMAP_LABELS[g]).join(", ")}.`, { size: 9 });

  w.heading("Limits this plan respects");
  w.table(["When", "Nutrient", "Limit", "Type", "Why"], limitRows(plan), { columnStyles: { 4: { cellWidth: 200 } } });
  if (rules.conflicts.length) {
    w.paragraph("Adjustments", { bold: true, size: 9 });
    w.bullets(rules.conflicts);
  }
  if (rules.notes.length) {
    w.paragraph("Notes for your diet", { bold: true, size: 9 });
    w.bullets(rules.notes);
  }
  if (plan.warnings.length) {
    w.paragraph("Warnings", { bold: true, size: 9, color: 160 });
    w.bullets(plan.warnings);
  }

  w.heading("Meals for the week", true);
  const meals = mealRows(plan);
  w.table(meals.header, meals.rows, { columnStyles: { 2: { cellWidth: 150 } } });

  w.heading("Daily totals");
  const totals = dailyTotalRows(plan);
  w.table(totals.header, totals.rows);

  w.heading("Recipes", true);
  for (const card of recipeCards(plan)) {
    w.ensure(80);
    w.paragraph(card.title, { bold: true, size: 11, color: 20 });
    w.paragraph(`${card.prepMin} min · planned at ${card.portions} portion · amounts below are for 1 serving`, { size: 8, color: 110 });
    w.bullets(card.ingredients);
    w.bullets(card.steps, { numbered: true });
    w.y += 8;
  }

  w.heading(`Grocery list (for ${profile.householdSize} ${profile.householdSize === 1 ? "person" : "people"})`, true);
  groceryTable(w, weekGroceryList(input));

  w.footer();
  return doc;
}

export async function downloadPlanPdf(input: ExportInput, filename: string) {
  (await buildPlanPdf(input)).save(filename);
}

/** Grocery list only, for the range shown on the grocery page. */
export async function buildGroceryPdf(list: GroceryList, subtitle: string): Promise<jsPDF> {
  const { jsPDF, autoTable } = await loadPdf();
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const w = new Writer(doc, autoTable);
  w.title("Grocery list", subtitle);
  groceryTable(w, list);
  w.footer();
  return doc;
}

export async function downloadGroceryPdf(list: GroceryList, subtitle: string, filename: string) {
  (await buildGroceryPdf(list, subtitle)).save(filename);
}
