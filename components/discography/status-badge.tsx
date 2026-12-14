"use client"

import { Badge } from "@/components/ui/badge"
import type { ReleaseCoverageStatus } from "@/types/discography"
import { CheckCircle2, Clock, Disc3, AlertTriangle, XCircle, CalendarClock } from "lucide-react"

export { BRAND_ACCENT_DOT, BrandBadge, formatJpDate } from "imas-music-metadata"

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
