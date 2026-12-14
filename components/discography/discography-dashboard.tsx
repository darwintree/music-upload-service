"use client"

import { useState, useEffect, useCallback } from "react"
import { useSearchParams } from "next/navigation"
import { DiscographyView, readDiscographyQuery, type DiscographyQuery } from "imas-music-metadata"
import { Upload, RefreshCw, AlertCircle } from "lucide-react"
import { replaceUrlQuery, rememberCurrentListUrl } from "@/lib/url-state"
import { Button } from "@/components/ui/button"
import { Alert, AlertDescription } from "@/components/ui/alert"
import type { LibrarySummary, ReleaseCoverageStatus, ReleaseSummary } from "@/types/discography"
import { CoverageStatusBadge } from "./status-badge"
import { resolveCoverUrl } from "./cover-image"
import { albumUploadTarget, getReleaseHref, useReleaseNavigation } from "./release-adapters"
import { ReleaseUploadModal, type UploadModalTarget } from "./release-upload-modal"

interface ReleaseListResponse {
  total: number
  page: number
  pageSize: number
  items: ReleaseSummary[]
}

const STATUS_FILTERS: Array<{ value: string; label: string }> = [
  { value: "all", label: "全部" },
  { value: "actionable", label: "仅看缺口" },
  { value: "missing", label: "仅缺失" },
  { value: "missing_with_alt", label: "有同曲" },
  { value: "partial", label: "部分缺失" },
  { value: "complete", label: "已收录" },
  { value: "uploaded", label: "待同步" },
  { value: "upcoming", label: "未发售" },
]

const TILE_RING_CLASS: Record<ReleaseCoverageStatus, string> = {
  missing: "ring-2 ring-rose-500/90",
  missing_with_alt: "ring-2 ring-violet-500/90",
  partial: "ring-2 ring-amber-400/95",
  uploaded: "ring-2 ring-blue-500/90",
  upcoming: "ring-1 ring-slate-300 dark:ring-slate-600",
  complete: "ring-1 ring-slate-200/90 dark:ring-slate-700",
}

const TILE_IMG_FILTER_CLASS: Partial<Record<ReleaseCoverageStatus, string>> = {
  missing: "grayscale-[65%] brightness-[0.72] group-hover:grayscale-0 group-hover:brightness-100",
  missing_with_alt: "saturate-75 brightness-[0.88] group-hover:saturate-100 group-hover:brightness-100",
  upcoming: "opacity-75 group-hover:opacity-100",
}

const VALID_STATUS_SET = new Set(STATUS_FILTERS.map((s) => s.value))

const cornerBadges = {
  complete: ["✓", "bg-emerald-600"],
  missing: ["缺", "bg-rose-600"],
  missing_with_alt: ["同曲", "bg-violet-600"],
  partial: ["", "bg-amber-600"],
  uploaded: ["待", "bg-blue-600"],
  upcoming: ["未", "bg-slate-700"],
}

function coverage(item: ReleaseSummary) {
  return <CoverageStatusBadge status={item.status} fraction={`${item.matchedTracks}/${item.countedTracks}`} />
}

function readFilters(params: Pick<URLSearchParams, "get">) {
  const query = readDiscographyQuery({ getSearchParam: key => params.get(key), getReleaseHref })
  const status = params.get("status") || "all"
  const cards = params.get("view") === "cards"
  if (cards) query.view = "list"
  if (query.mediaType === "Blu-ray" || query.mediaType === "DVD") query.includeVideo = true
  const sortParam = params.get("sort")
  const sort =
    sortParam === "release_date_desc" || sortParam === "release_date_asc"
      ? sortParam
      : "official"
  return {
    ...query, cards,
    status: VALID_STATUS_SET.has(status) ? status : "all",
    year: params.get("year") || "all",
    sort,
    ignoreOptional: params.get("opt") !== "0",
    page: query.view === "list" && !cards ? Math.max(1, parseInt(params.get("page") || "1", 10) || 1) : 1,
  }
}

export function DiscographyDashboard() {
  const searchParams = useSearchParams()
  const [summary, setSummary] = useState<LibrarySummary | null>(null)
  const [listData, setListData] = useState<ReleaseListResponse>({
    total: 0,
    page: 1,
    pageSize: 2000,
    items: [],
  })
  const [isLoadingList, setIsLoadingList] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const navigation = useReleaseNavigation()
  const [filters, setFilters] = useState(() => readFilters(searchParams))
  const { brand, mediaType, q, view, cards, status, year, sort, ignoreOptional, includeVideo, page } = filters
  const [debouncedQuery, setDebouncedQuery] = useState(q)
  const [revision, setRevision] = useState(0)
  const refresh = () => setRevision(value => value + 1)
  const paginated = view === "list" && !cards
  const pageSize = paginated ? 30 : 2000
  const pages = Math.ceil(listData.total / pageSize)

  function update(patch: Partial<typeof filters>) {
    setFilters(previous => ({ ...previous, page: 1, ...patch }))
  }

  const [uploadTarget, setUploadTarget] = useState<UploadModalTarget | null>(null)

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(q.trim())
    }, 220)
    return () => clearTimeout(timer)
  }, [q])

  useEffect(() => {
    replaceUrlQuery({
      brand: brand !== "all" ? brand : null,
      status: status !== "all" ? status : null,
      year: year !== "all" ? year : null,
      sort: sort !== "official" ? sort : null,
      view: cards ? "cards" : view === "list" ? "list" : null,
      mediaType: mediaType !== "all" ? mediaType : null,
      page: page > 1 ? String(page) : null,
      q: debouncedQuery || null,
      opt: !ignoreOptional ? "0" : null,
      video: includeVideo ? "1" : null,
    })
    rememberCurrentListUrl()
  }, [brand, status, year, sort, cards, view, mediaType, page, debouncedQuery, ignoreOptional, includeVideo])
  // 响应浏览器前进/后退恢复 URL 状态
  useEffect(() => {
    const onPopState = () => {
      const sp = new URLSearchParams(window.location.search)
      const tab = sp.get("tab")
      if (tab && tab !== "discography") return
      const next = readFilters(sp)
      setFilters(next)
      setDebouncedQuery(next.q)
    }
    window.addEventListener("popstate", onPopState)
    return () => window.removeEventListener("popstate", onPopState)
  }, [])

  const loadSummary = useCallback(async (signal?: AbortSignal) => {
    try {
      const qs = new URLSearchParams({
        ignoreOptional: String(ignoreOptional),
        includeVideo: String(includeVideo),
      })
      const res = await fetch(`/api/discography/summary?${qs}`, { signal })
      if (!res.ok) throw new Error("Failed to load summary")
      setSummary(await res.json())
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return
      console.error(err)
      setError("加载曲库统计失败")
    }
  }, [ignoreOptional, includeVideo])

  const loadList = useCallback(async (signal?: AbortSignal) => {
    setIsLoadingList(true)
    setError(null)
    try {
      const qs = new URLSearchParams({
        brand,
        status,
        year,
        sort: sort === "official" ? "release_date_asc" : sort,
        q: debouncedQuery,
        ignoreOptional: String(ignoreOptional),
        includeVideo: String(includeVideo),
        mediaType,
        compact: view === "shelf" ? "1" : "0",
        page: String(page),
        pageSize: String(pageSize),
      })
      const res = await fetch(`/api/discography/releases?${qs}`, { signal })
      if (!res.ok) throw new Error("Failed to load releases")
      setListData(await res.json())
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return
      console.error(err)
      setError("加载 Discography 列表失败")
    } finally {
      if (!signal?.aborted) setIsLoadingList(false)
    }
  }, [brand, mediaType, view, page, pageSize, status, year, sort, debouncedQuery, ignoreOptional, includeVideo])

  useEffect(() => {
    const controller = new AbortController()
    loadSummary(controller.signal)
    return () => controller.abort()
  }, [loadSummary, revision])

  useEffect(() => {
    const controller = new AbortController()
    loadList(controller.signal)
    return () => controller.abort()
  }, [loadList, revision])

  function uploadButton(item: ReleaseSummary, compact = false) {
    if (item.status === "complete") return null
    return (
      <Button size={compact ? "icon" : "sm"} className={compact ? "size-7" : ""}
        aria-label={`上传 ${item.title}`} onClick={() => setUploadTarget(albumUploadTarget(item))}>
        <Upload />{!compact && "上传"}
      </Button>
    )
  }

  function banner() {
    return (
      <div className="mb-4 space-y-3">
        {error && (
          <Alert variant="destructive">
            <AlertCircle className="h-4 w-4" />
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        {summary && !summary.catalogAvailable && (
          <Alert>
            <AlertCircle className="h-4 w-4" />
            <AlertDescription>
              尚未检测到官方 Discography 数据库。请先运行{" "}
              <code>packages/imas-music-metadata/scraper/imas_discography_aggregator.py --sqlite ./data/catalog.db</code> 生成目录库。
            </AlertDescription>
          </Alert>
        )}

        <section className="rounded-xl border bg-white dark:bg-slate-900 px-4 py-3.5 space-y-3 shadow-2xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <h2 className="text-xl font-extrabold tracking-wide text-sky-600 dark:text-sky-400">
                DISCOGRAPHY
              </h2>
              {summary && (
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  总收录{" "}
                  <strong className="text-emerald-600 dark:text-emerald-400">
                    {summary.totals.completionRate}%
                  </strong>{" "}
                  （已收 {summary.totals.complete} / 共 {summary.totals.total} · 缺失 {summary.totals.missing} ·
                  有同曲 {summary.totals.missingWithAlt} · 部分 {summary.totals.partial}）
                </span>
              )}
            </div>
            <span className="text-xs">
              {summary && (summary.navidromeAvailable
                ? `Navidrome · ${summary.navidromeAlbumCount} 张 / ${summary.navidromeTrackCount} 曲`
                : "Navidrome 不可用")}
            </span>
            <Button variant="outline" size="sm" onClick={refresh}><RefreshCw />刷新</Button>
          </div>
        </section>
      </div>
    )
  }

  function filterExtras() {
    return (
      <>
        <select
          value={year}
          onChange={(e) => update({ year: e.target.value })}
          aria-label="按年份筛选"
          className="h-8 rounded-md border border-input bg-white dark:bg-slate-900 px-2 text-xs"
        >
          <option value="all">全部年份</option>
          {(summary?.availableYears || []).map((y) => (
            <option key={y} value={y}>
              {y}年
            </option>
          ))}
        </select>

        <select
          value={sort}
          onChange={(e) => update({ sort: e.target.value })}
          aria-label="系列排序"
          className="h-8 rounded-md border border-input bg-white dark:bg-slate-900 px-2 text-xs"
        >
          <option value="official">系列：官网顺序</option>
          <option value="release_date_desc">系列：新 → 旧</option>
          <option value="release_date_asc">系列：旧 → 新</option>
        </select>

        <label className="inline-flex items-center gap-1 text-xs text-slate-600 dark:text-slate-300 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={ignoreOptional}
            onChange={(e) => update({ ignoreOptional: e.target.checked })}
            className="rounded border-input"
          />
          忽略伴奏/剧
        </label>
        <Button size="sm" variant={cards ? "default" : "outline"} aria-pressed={cards}
          onClick={() => update({ cards: !cards, view: "list" })}>卡片</Button>
        <div className="flex flex-wrap gap-1">
          {STATUS_FILTERS.map(({ value, label }) => (
            <button key={value} type="button" aria-pressed={status === value}
              className="rounded-full border px-2 py-1 text-xs aria-pressed:bg-primary aria-pressed:text-primary-foreground"
              onClick={() => update({ status: value })}>{label}</button>
          ))}
        </div>
      </>
    )
  }

  return (
    <div className={cards ? "[&>div:first-child]:grid md:[&>div:first-child]:grid-cols-2 [&>div:first-child>:not(article)]:col-span-full [&_article]:m-2 [&_article]:rounded-xl [&_article]:border [&_article]:p-3" : ""}>
      <DiscographyView
        navigation={navigation}
        releases={listData.items}
        total={listData.total}
        loading={isLoadingList}
        seriesOrder={sort === "official" ? summary?.seriesOrder : undefined}
        query={{ brand, mediaType, q, view, includeVideo }}
        onQueryChange={(next: DiscographyQuery) => update({ ...next, cards: cards && next.view === "list" && (
          next.brand !== brand || next.mediaType !== mediaType || next.q !== q || next.includeVideo !== includeVideo
        ) })}
        coverUrlResolver={resolveCoverUrl}
        pagination={paginated && (pages > 1 || page > 1) && (
          <nav className="mt-5 flex items-center justify-center gap-3">
            <Button disabled={page <= 1} onClick={() => update({ page: Math.min(page - 1, Math.max(1, pages)) })}>上一页</Button>
            {page} / {Math.max(1, pages)}
            <Button disabled={page >= pages} onClick={() => update({ page: page + 1 })}>下一页</Button>
          </nav>
        )}
        extensions={{
          renderHeaderBanner: banner,
          renderBrandStats: key => {
            const stats = summary?.brands.find(row => row.brand === key)
            return stats && <span className="rounded bg-slate-500/15 px-1 text-xs">{stats.complete}/{stats.total} · {stats.completionRate}%</span>
          },
          renderFilterExtras: filterExtras,
          getTileRingClass: item => TILE_RING_CLASS[item.status],
          getTileImageClass: item => TILE_IMG_FILTER_CLASS[item.status] || "",
          renderTileOverlay: item => {
            const [label, color] = cornerBadges[item.status]
            return <span className={`absolute left-1 top-1 rounded px-1 text-[10px] font-bold text-white ${color}`}>
              {label || `${item.matchedTracks}/${item.countedTracks}`}
            </span>
          },
          renderTileHoverActions: item => uploadButton(item, true),
          renderHoverBarExtras: item => <>{coverage(item)}{uploadButton(item)}</>,
          renderListRowBadges: coverage,
          renderListRowExtras: item => (
            <p className="text-xs text-muted-foreground">
              {[
                item.matchedAlbumName,
                `${item.matchedTracks}/${item.countedTracks} 曲`,
                item.relatedAltTracks > 0 ? `同曲 +${item.relatedAltTracks}` : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
          ),
          renderListRowActions: item => uploadButton(item),
        }}
      />
      <ReleaseUploadModal target={uploadTarget} onClose={() => setUploadTarget(null)} onUploadComplete={refresh} />
    </div>
  )
}
