import type { BrandKey } from "@/lib/discography/catalog-core"
export const BRAND_ACCENT_DOT: Record<BrandKey, string> = {
  "765pro": "bg-rose-500",
  dearly_stars: "bg-pink-400",
  cinderella_girls: "bg-sky-500",
  million_live: "bg-amber-400",
  sidem: "bg-emerald-500",
  shiny_colors: "bg-cyan-400",
  gakuen: "bg-orange-500",
  va_liv: "bg-indigo-500",
  cross_brand: "bg-purple-500",
}

const BRAND_COLORS: Record<BrandKey, string> = {
  "765pro": "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/60 dark:text-rose-200 dark:border-rose-900",
  dearly_stars: "bg-pink-50 text-pink-700 border-pink-200 dark:bg-pink-950/60 dark:text-pink-200 dark:border-pink-900",
  cinderella_girls: "bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/60 dark:text-sky-200 dark:border-sky-900",
  million_live: "bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-200 dark:border-amber-900",
  sidem: "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-200 dark:border-emerald-900",
  shiny_colors: "bg-cyan-50 text-cyan-700 border-cyan-200 dark:bg-cyan-950/60 dark:text-cyan-200 dark:border-cyan-900",
  gakuen: "bg-orange-50 text-orange-700 border-orange-200 dark:bg-orange-950/60 dark:text-orange-200 dark:border-orange-900",
  va_liv: "bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/60 dark:text-indigo-200 dark:border-indigo-900",
  cross_brand: "bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-950/60 dark:text-purple-200 dark:border-purple-900",
}

export function BrandBadge({ brand, label }: { brand: BrandKey; label: string }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium ${BRAND_COLORS[brand] || ""}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${BRAND_ACCENT_DOT[brand] || "bg-slate-400"}`} />
      {label}
    </span>
  )
}

export function formatJpDate(isoDate: string): string {
  if (!isoDate) return ""
  return isoDate.replace(/-/g, ".")
}
