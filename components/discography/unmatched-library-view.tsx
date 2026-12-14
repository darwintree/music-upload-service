"use client"

import { useState, useEffect, useCallback } from "react"
import { useSearchParams } from "next/navigation"
import { replaceUrlQuery } from "@/lib/url-state"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import { Alert, AlertDescription } from "@/components/ui/alert"
import type { BrandKey, UnmatchedLibraryAlbum } from "@/types/discography"
import { BRAND_ACCENT_DOT, BrandBadge } from "./status-badge"
import {
  Search,
  RefreshCw,
  AlertCircle,
  FolderSearch,
  Folder,
  ChevronDown,
  ChevronRight,
  Music2,
  Disc3,
  Radio,
  Sparkles,
  Gift,
  Mic2,
  Library,
} from "lucide-react"

interface UnmatchedResponse {
  total: number
  totalTracks: number
  page: number
  pageSize: number
  counts: {
    all: number
    regular_unmatched: number
    solo_or_venue: number
    bd_or_bonus: number
    spinoff_radio_ost: number
    streaming_single: number
    live_or_arrange: number
  }
  brandCounts: Array<{ brand: string; label: string; count: number }>
  items: UnmatchedLibraryAlbum[]
}

const CATEGORY_META: Record<
  UnmatchedLibraryAlbum["categoryHint"],
  { label: string; badgeClass: string; desc: string }
> = {
  regular_unmatched: {
    label: "待排查普通 CD",
    badgeClass: "bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800",
    desc: "优先排查：可能是官方 CD 但缺品番/标签差异，或尚未被目录源收录的常规专辑",
  },
  solo_or_venue: {
    label: "场贩 / Solo 盘",
    badgeClass: "bg-rose-100 text-rose-800 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800",
    desc: "SOLO COLLECTION、SPECIAL SOLO RECORDS、演唱会场贩/限定盘等（官网普通盘目录常不收录）",
  },
  bd_or_bonus: {
    label: "BD / 漫画 / 特典",
    badgeClass: "bg-sky-100 text-sky-800 border-sky-200 dark:bg-sky-950/60 dark:text-sky-300 dark:border-sky-800",
    desc: "动画 Blu-ray/DVD 附赠盘、漫画特装版特典 CD、门店联动限定盘等",
  },
  spinoff_radio_ost: {
    label: "广播 / OST / 衍生",
    badgeClass: "bg-teal-100 text-teal-800 border-teal-200 dark:bg-teal-950/60 dark:text-teal-300 dark:border-teal-800",
    desc: "ぷちます！、广播节目 CD、原声带 OST、MASTER BOX、纯伴奏集或衍生企划作品",
  },
  streaming_single: {
    label: "流媒体 / 单曲",
    badgeClass: "bg-violet-100 text-violet-800 border-violet-200 dark:bg-violet-950/60 dark:text-violet-300 dark:border-violet-800",
    desc: "1–2 轨单曲或先行配信（其曲目已在对应官方专辑页展示为「站内关联同曲目」）",
  },
  live_or_arrange: {
    label: "LIVE / 改编",
    badgeClass: "bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700",
    desc: "MOIW、演唱会音轨、交响音乐会、钢琴集等非原版录音室发行",
  },
}

function formatDuration(sec: number): string {
  if (!sec || sec <= 0) return ""
  const m = Math.floor(sec / 60)
  const s = Math.round(sec % 60)
  return `${m}:${String(s).padStart(2, "0")}`
}

const VALID_UNMATCHED_CATEGORIES = new Set([
  "all",
  "regular_unmatched",
  "solo_or_venue",
  "bd_or_bonus",
  "spinoff_radio_ost",
  "streaming_single",
  "live_or_arrange",
])

export function UnmatchedLibraryView() {
  const searchParams = useSearchParams()
  const initialCatRaw = searchParams.get("category") || "all"
  const initialCat = VALID_UNMATCHED_CATEGORIES.has(initialCatRaw) ? initialCatRaw : "all"
  const initialBrand = searchParams.get("brand") || "all"
  const initialQuery = searchParams.get("q") || ""
  const initialPageRaw = Number.parseInt(searchParams.get("page") || "1", 10)
  const initialPage = Number.isFinite(initialPageRaw) && initialPageRaw > 0 ? initialPageRaw : 1

  const [data, setData] = useState<UnmatchedResponse | null>(null)
  const [category, setCategory] = useState<string>(initialCat)
  const [brand, setBrand] = useState<string>(initialBrand)
  const [searchInput, setSearchInput] = useState<string>(initialQuery)
  const [debouncedQuery, setDebouncedQuery] = useState<string>(initialQuery)
  const [page, setPage] = useState<number>(initialPage)
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set())
  const [isLoading, setIsLoading] = useState<boolean>(true)
  const [error, setError] = useState<string | null>(null)

  const pageSize = 80

  useEffect(() => {
    const timer = setTimeout(() => {
      const next = searchInput.trim()
      setDebouncedQuery((prev) => {
        if (prev !== next) setPage(1)
        return next
      })
    }, 220)
    return () => clearTimeout(timer)
  }, [searchInput])

  useEffect(() => {
    replaceUrlQuery({
      tab: "unmatched",
      category: category !== "all" ? category : null,
      brand: brand !== "all" ? brand : null,
      q: debouncedQuery || null,
      page: page > 1 ? String(page) : null,
    })
  }, [category, brand, debouncedQuery, page])

  useEffect(() => {
    const onPopState = () => {
      const sp = new URLSearchParams(window.location.search)
      if (sp.get("tab") !== "unmatched") return
      const cat = sp.get("category") || "all"
      setCategory(VALID_UNMATCHED_CATEGORIES.has(cat) ? cat : "all")
      setBrand(sp.get("brand") || "all")
      const q = sp.get("q") || ""
      setSearchInput(q)
      setDebouncedQuery(q)
      const p = Number.parseInt(sp.get("page") || "1", 10)
      setPage(Number.isFinite(p) && p > 0 ? p : 1)
    }
    window.addEventListener("popstate", onPopState)
    return () => window.removeEventListener("popstate", onPopState)
  }, [])

  const loadUnmatched = useCallback(async (signal?: AbortSignal) => {
    setIsLoading(true)
    setError(null)
    try {
      const qs = new URLSearchParams({
        brand,
        category,
        q: debouncedQuery,
        page: String(page),
        pageSize: String(pageSize),
        includeTracks: "true",
      })
      const res = await fetch(`/api/discography/unmatched?${qs}`, { signal })
      if (!res.ok) throw new Error("Failed to load unmatched library")
      setData(await res.json())
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return
      console.error(err)
      setError("加载未匹配曲库失败")
    } finally {
      if (!signal?.aborted) setIsLoading(false)
    }
  }, [brand, category, debouncedQuery, page])

  useEffect(() => {
    const controller = new AbortController()
    loadUnmatched(controller.signal)
    return () => controller.abort()
  }, [loadUnmatched])

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const expandAllVisible = () => {
    if (!data) return
    setExpandedIds(new Set(data.items.map((x) => x.id)))
  }

  const collapseAll = () => {
    setExpandedIds(new Set())
  }

  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1

  const categoryTabs = [
    { value: "all", label: "全部未匹配", count: data?.counts.all ?? 0, icon: <FolderSearch className="h-3.5 w-3.5" /> },
    {
      value: "regular_unmatched",
      label: "待排查普通 CD",
      count: data?.counts.regular_unmatched ?? 0,
      icon: <Disc3 className="h-3.5 w-3.5" />,
    },
    {
      value: "solo_or_venue",
      label: "场贩 / Solo 盘",
      count: data?.counts.solo_or_venue ?? 0,
      icon: <Mic2 className="h-3.5 w-3.5" />,
    },
    {
      value: "bd_or_bonus",
      label: "BD / 漫画 / 特典",
      count: data?.counts.bd_or_bonus ?? 0,
      icon: <Gift className="h-3.5 w-3.5" />,
    },
    {
      value: "spinoff_radio_ost",
      label: "广播 / OST / 衍生",
      count: data?.counts.spinoff_radio_ost ?? 0,
      icon: <Library className="h-3.5 w-3.5" />,
    },
    {
      value: "streaming_single",
      label: "流媒体 / 单曲",
      count: data?.counts.streaming_single ?? 0,
      icon: <Radio className="h-3.5 w-3.5" />,
    },
    {
      value: "live_or_arrange",
      label: "LIVE / 改编",
      count: data?.counts.live_or_arrange ?? 0,
      icon: <Sparkles className="h-3.5 w-3.5" />,
    },
  ]

  return (
    <div className="space-y-4 pb-12">
      {error && (
        <Alert variant="destructive">
          <AlertCircle className="h-4 w-4" />
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      <section className="rounded-xl border bg-white dark:bg-slate-900 px-5 py-4 space-y-3.5 shadow-2xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-extrabold tracking-tight text-slate-900 dark:text-white flex items-center gap-2">
              <FolderSearch className="h-5 w-5 text-amber-600 dark:text-amber-400" />
              未匹配曲库 · 磁盘已有但未关联官方发行
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              列出 Navidrome 曲库中尚未匹配到官方 Discography 的本地专辑与具体文件路径，便于排查元数据问题、特典/Solo 盘、流媒体散曲或规则漏配。
            </p>
          </div>
          <div className="flex items-center gap-2">
            {data && (
              <span className="text-xs text-slate-500 font-mono">
                当前筛选 {data.total} 张专辑 / {data.totalTracks} 个文件
              </span>
            )}
            <Button variant="outline" size="sm" onClick={() => loadUnmatched()} className="h-8 gap-1.5 text-xs">
              <RefreshCw className="h-3.5 w-3.5" />
              刷新
            </Button>
          </div>
        </div>

        {/* 分类标签页 */}
        <div className="flex flex-wrap items-center gap-1.5">
          {categoryTabs.map((tab) => {
            const active = category === tab.value
            return (
              <button
                key={tab.value}
                type="button"
                onClick={() => {
                  setCategory(tab.value)
                  setPage(1)
                }}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors border ${
                  active
                    ? "bg-slate-900 text-white border-slate-900 dark:bg-white dark:text-slate-900 dark:border-white"
                    : "bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-slate-300"
                }`}
              >
                {tab.icon}
                <span>{tab.label}</span>
                <span className="font-mono text-[11px] opacity-75">{tab.count}</span>
              </button>
            )
          })}
        </div>

        {/* 品牌筛选条 */}
        {data && data.brandCounts.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setBrand("all")
                setPage(1)
              }}
              className={`rounded-full px-3 py-1 text-xs font-medium border transition-colors ${
                brand === "all"
                  ? "bg-primary text-primary-foreground border-primary"
                  : "bg-white dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-slate-300"
              }`}
            >
              全部品牌
            </button>
            {data.brandCounts.map((b) => {
              const active = brand === b.brand
              return (
                <button
                  key={b.brand}
                  type="button"
                  onClick={() => {
                    setBrand(active ? "all" : b.brand)
                    setPage(1)
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium border transition-colors ${
                    active
                      ? "bg-primary text-primary-foreground border-primary"
                      : "bg-white dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-slate-300"
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      BRAND_ACCENT_DOT[b.brand as BrandKey] || "bg-slate-400"
                    }`}
                  />
                  <span>{b.label}</span>
                  <span className="font-mono text-[11px] opacity-70">{b.count}</span>
                </button>
              )
            })}
          </div>
        )}

        {/* 搜索与批量展开控制 */}
        <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-slate-100 dark:border-slate-800">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <Input
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="搜索专辑名、目录路径、文件名、曲名、品番..."
              className="pl-8 h-8 text-xs bg-slate-50/70 dark:bg-slate-800"
            />
          </div>
          <Button variant="outline" size="sm" onClick={expandAllVisible} className="h-8 text-xs">
            展开当前页文件
          </Button>
          <Button variant="ghost" size="sm" onClick={collapseAll} className="h-8 text-xs">
            全部收起
          </Button>
        </div>

        {category !== "all" && CATEGORY_META[category as UnmatchedLibraryAlbum["categoryHint"]] && (
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            {CATEGORY_META[category as UnmatchedLibraryAlbum["categoryHint"]].desc}
          </p>
        )}
      </section>

      {isLoading ? (
        <div className="rounded-xl border bg-white dark:bg-slate-900 p-8 space-y-3 animate-pulse">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-16 bg-slate-100 dark:bg-slate-800 rounded-lg" />
          ))}
        </div>
      ) : !data || data.items.length === 0 ? (
        <div className="rounded-xl border bg-white dark:bg-slate-900 py-20 text-center text-sm text-slate-500">
          当前筛选条件下没有未匹配的本地文件
        </div>
      ) : (
        <div className="rounded-xl border bg-white dark:bg-slate-900 overflow-hidden divide-y divide-slate-100 dark:divide-slate-800">
          {data.items.map((item) => {
            const isExpanded = expandedIds.has(item.id)
            const catMeta = CATEGORY_META[item.categoryHint]
            const isKnownBrand = item.brandHint in BRAND_ACCENT_DOT

            return (
              <div key={item.id} className="transition-colors hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                <button
                  type="button"
                  onClick={() => toggleExpand(item.id)}
                  className="w-full text-left px-4 py-3 flex items-start gap-3"
                >
                  <span className="mt-0.5 text-slate-400 shrink-0">
                    {isExpanded ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                  </span>

                  <div className="flex-1 min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-medium border ${catMeta.badgeClass}`}
                      >
                        {catMeta.label}
                      </span>
                      {isKnownBrand ? (
                        <BrandBadge
                          brand={item.brandHint as BrandKey}
                          label={
                            data.brandCounts.find((b) => b.brand === item.brandHint)?.label || item.brandHint
                          }
                        />
                      ) : (
                        <Badge variant="outline" className="text-[10px] font-normal">
                          未分类
                        </Badge>
                      )}
                      {item.year > 0 && (
                        <span className="text-[11px] font-mono text-slate-500">{item.year}</span>
                      )}
                      {item.catalogNum && (
                        <code className="text-[11px] px-1.5 py-0.5 rounded bg-muted text-foreground">
                          {item.catalogNum}
                        </code>
                      )}
                      <span className="text-[11px] text-slate-500 font-mono ml-auto shrink-0">
                        {item.songCount} 首
                      </span>
                    </div>

                    <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {item.name || "[无专辑名]"}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                      <span className="inline-flex items-center gap-1 font-mono break-all">
                        <Folder className="h-3 w-3 shrink-0 text-slate-400" />
                        {item.folderPath || item.samplePath}
                      </span>
                      {item.albumArtist && (
                        <span className="truncate max-w-xs">艺人：{item.albumArtist}</span>
                      )}
                    </div>
                  </div>
                </button>

                {isExpanded && item.tracks && item.tracks.length > 0 && (
                  <div className="px-4 pb-3 pl-11">
                    <div className="rounded-lg border bg-slate-50/70 dark:bg-slate-950/60 divide-y divide-slate-200/60 dark:divide-slate-800 overflow-hidden">
                      {item.tracks.map((tr) => {
                        const fileName = tr.path.split("/").pop() || tr.path
                        return (
                          <div
                            key={tr.id}
                            className="px-3 py-1.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-xs"
                          >
                            <div className="flex items-start gap-2 min-w-0">
                              <Music2 className="h-3.5 w-3.5 text-slate-400 mt-0.5 shrink-0" />
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <span className="font-mono text-[11px] text-slate-400 shrink-0">
                                    {tr.discNumber > 1 ? `${tr.discNumber}-` : ""}
                                    {tr.trackNumber > 0 ? String(tr.trackNumber).padStart(2, "0") : "--"}
                                  </span>
                                  <span className="font-medium text-slate-800 dark:text-slate-200 truncate">
                                    {tr.title || fileName}
                                  </span>
                                </div>
                                <div className="text-[11px] text-slate-500 font-mono truncate">
                                  {fileName}
                                  {tr.artist ? ` · ${tr.artist}` : ""}
                                </div>
                              </div>
                            </div>
                            <div className="flex items-center gap-2 shrink-0 pl-5 sm:pl-0 text-[11px] font-mono text-slate-500">
                              {tr.duration > 0 && <span>{formatDuration(tr.duration)}</span>}
                              <span className="uppercase">
                                {tr.suffix}
                                {tr.bitRate ? ` ${tr.bitRate}k` : ""}
                              </span>
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}

      {/* 分页条 */}
      {data && totalPages > 1 && (
        <div className="flex items-center justify-between pt-2 text-xs text-slate-500">
          <span>
            第 {data.page} / {totalPages} 页（共 {data.total} 张未匹配专辑）
          </span>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              className="h-8 text-xs"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              上一页
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="h-8 text-xs"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            >
              下一页
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}
