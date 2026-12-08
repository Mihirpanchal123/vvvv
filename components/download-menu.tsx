"use client";

import { useRef, useState } from "react";
import { groceryCsv, mealPlanCsv } from "@/lib/export/csv";
import { fileStem, weekGroceryList, type ExportInput } from "@/lib/export/data";

export interface DownloadOption {
  label: string;
  description: string;
  /** Builds and saves the file. May be async (PDFs load their library on demand). */
  run: () => void | Promise<void>;
}

/** Save text as a file through a temporary object URL. */
export function downloadText(text: string, filename: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** A "Download" button that opens a short list of file formats. */
export function DownloadMenu({ options, label = "Download" }: { options: DownloadOption[]; label?: string }) {
  const ref = useRef<HTMLDetailsElement>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function choose(o: DownloadOption) {
    setBusy(o.label);
    setError(null);
    try {
      await o.run();
      ref.current?.removeAttribute("open");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't create the file.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <details ref={ref} className="no-print relative">
      <summary className="inline-flex min-h-10 cursor-pointer list-none items-center gap-1.5 rounded-lg border border-line bg-surface px-4 py-2 text-sm font-medium hover:bg-surface-2 [&::-webkit-details-marker]:hidden">
        {busy ? "Preparing…" : label}
        <span aria-hidden>▾</span>
      </summary>
      <div className="absolute right-0 z-20 mt-1 w-72 rounded-lg border border-line bg-surface p-1 shadow-lg">
        {options.map((o) => (
          <button
            key={o.label}
            type="button"
            disabled={!!busy}
            onClick={() => choose(o)}
            className="flex w-full flex-col items-start rounded-md px-3 py-2 text-left hover:bg-surface-2 disabled:opacity-60"
          >
            <span className="text-sm font-medium">{o.label}</span>
            <span className="text-xs text-muted">{o.description}</span>
          </button>
        ))}
        {error && <p role="alert" className="px-3 py-2 text-xs text-danger">{error}</p>}
      </div>
    </details>
  );
}

/** Download options for a whole plan: full PDF, meal-plan spreadsheet and grocery-list spreadsheet. */
export function planDownloadOptions(input: ExportInput): DownloadOption[] {
  const { plan } = input;
  return [
    {
      label: "Full plan (PDF)",
      description: "Your diet and limits, meals, daily totals, recipes and grocery list",
      run: async () => {
        const { downloadPlanPdf } = await import("@/lib/export/pdf");
        await downloadPlanPdf(input, `${fileStem("meal-plan", plan)}.pdf`);
      },
    },
    {
      label: "Meal plan (spreadsheet)",
      description: "CSV for Excel, Numbers or Google Sheets: every meal with its nutrients",
      run: () => downloadText(mealPlanCsv(plan), `${fileStem("meal-plan", plan)}.csv`, "text/csv;charset=utf-8"),
    },
    {
      label: "Grocery list (spreadsheet)",
      description: "CSV of the whole week's shopping, sorted by aisle",
      run: () => downloadText(groceryCsv(weekGroceryList(input)), `${fileStem("grocery-list", plan)}.csv`, "text/csv;charset=utf-8"),
    },
  ];
}
