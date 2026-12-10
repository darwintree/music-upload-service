"use client"

import { Badge } from "@/components/ui/badge"
import type { BrandKey, ReleaseCoverageStatus } from "@/types/discography"
import { CheckCircle2, Clock, Disc3, AlertTriangle, XCircle, CalendarClock } from "lucide-react"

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

export function CoverageStatusBadge({
  status,
  compact = false,
  fraction,
}: {
  status: ReleaseCoverageStatus
  compact?: boolean
  fraction?: string
}) {
  const sizeCls = compact ? "px-1.5 py-0.5 text-[10px] shadow-xs" : "text-xs"
  switch (status) {
    case "complete":
      return (
        <Badge className={`bg-emerald-600/95 hover:bg-emerald-600 text-white gap-1 font-medium border-0 ${sizeCls}`}>
          <CheckCircle2 className="h-3 w-3 shrink-0" />
          已收录
        </Badge>
      )
    case "uploaded":
      return (
        <Badge className={`bg-blue-600/95 hover:bg-blue-600 text-white gap-1 font-medium border-0 ${sizeCls}`}>
          <Clock className="h-3 w-3 shrink-0" />
          待同步
        </Badge>
      )
    case "partial":
      return (
        <Badge className={`bg-amber-500/95 hover:bg-amber-500 text-white gap-1 font-medium border-0 ${sizeCls}`}>
          <AlertTriangle className="h-3 w-3 shrink-0" />
          {fraction ? `部分 ${fraction}` : "部分缺失"}
        </Badge>
      )
    case "missing_with_alt":
      return (
        <Badge className={`bg-violet-600/95 hover:bg-violet-600 text-white gap-1 font-medium border-0 ${sizeCls}`}>
          <Disc3 className="h-3 w-3 shrink-0" />
          {compact ? "有同曲" : "缺本盘 · 有同曲"}
        </Badge>
      )
    case "upcoming":
      return (
        <Badge className={`bg-slate-700/85 hover:bg-slate-700 text-white gap-1 font-medium border-0 ${sizeCls}`}>
          <CalendarClock className="h-3 w-3 shrink-0" />
          未发售
        </Badge>
      )
    case "missing":
    default:
      return (
        <Badge className={`bg-rose-600/95 hover:bg-rose-600 text-white gap-1 font-medium border-0 ${sizeCls}`}>
          <XCircle className="h-3 w-3 shrink-0" />
          缺失
        </Badge>
      )
  }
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
