"use client"

import { memo, useState, useEffect, useCallback, useMemo, useRef } from "react"
import Link from "next/link"
import { useSearchParams } from "next/navigation"
import { replaceUrlQuery, rememberCurrentListUrl } from "@/lib/url-state"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Alert, AlertDescription } from "@/components/ui/alert"
import type { BrandKey, LibrarySummary, MediaType, ReleaseCoverageStatus, ReleaseSummary } from "@/types/discography"
import { BRAND_ACCENT_DOT, BrandBadge, CoverageStatusBadge, formatJpDate } from "./status-badge"
import { CoverImage } from "./cover-image"
import { ReleaseUploadModal, type UploadModalTarget } from "./release-upload-modal"
import {
  Search,
  Upload,
  RefreshCw,
  AlertCircle,
  LayoutGrid,
  List,
  Library,
  Radio,
  Check,
} from "lucide-react"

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

const MEDIA_SECTION_ORDER: MediaType[] = ["CD", "Digital", "Blu-ray", "DVD", "Other"]
const MEDIA_SECTION_LABELS: Record<MediaType, string> = {
  CD: "CD",
  Digital: "DIGITAL",
  "Blu-ray": "Blu-ray",
  DVD: "DVD",
  Other: "OTHER",
}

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

const ShelfJacketTile = memo(function ShelfJacketTile({
  item,
  onHover,
  onUpload,
}: {
  item: ReleaseSummary
  onHover: (item: ReleaseSummary | null) => void
  onUpload: (item: ReleaseSummary) => void
}) {
  const isMissing = item.status === "missing"
  const isAlt = item.status === "missing_with_alt"
  const isPartial = item.status === "partial"
  const isUploaded = item.status === "uploaded"
  const isComplete = item.status === "complete"
  const isUpcoming = item.status === "upcoming"

  const ringClass = TILE_RING_CLASS[item.status]
  const imgFilterClass = TILE_IMG_FILTER_CLASS[item.status] || ""

  return (
    <div
      className={`group relative w-[84px] h-[84px] sm:w-[100px] sm:h-[100px] rounded-[4px] overflow-hidden bg-slate-100 dark:bg-slate-800 shrink-0 transition-all hover:z-20 hover:scale-[1.06] hover:shadow-lg ${ringClass}`}
      onMouseEnter={() => onHover(item)}
      onMouseLeave={() => onHover(null)}
    >
      <Link href={`/discography/${encodeURIComponent(item.slug)}`} className="block w-full h-full" title={item.title}>
        <CoverImage
          releaseSlug={item.slug}
          hasCover={Boolean(item.coverImageUrl)}
          coverUrl={item.coverImageUrl}
          alt={item.title}
          fallbackLabel={item.title}
          className={`w-full h-full object-cover transition-all duration-200 ${imgFilterClass}`}
          iconClassName="h-5 w-5 opacity-50"
        />
      </Link>

      {/* 右下角极简状态标，不破坏封面主体 */}
      {isComplete && (
        <span
          className="pointer-events-none absolute bottom-1 right-1 h-4 w-4 rounded-full bg-emerald-600/90 text-white flex items-center justify-center shadow-xs"
          title="已收录完整"
        >
          <Check className="h-2.5 w-2.5 stroke-[3]" />
        </span>
      )}
      {isMissing && (
        <span className="pointer-events-none absolute bottom-1 right-1 rounded-[3px] bg-rose-600/95 text-white px-1 py-0.5 text-[9px] font-bold leading-none shadow-xs">
          缺
        </span>
      )}
      {isAlt && (
        <span className="pointer-events-none absolute bottom-1 right-1 rounded-[3px] bg-violet-600/95 text-white px-1 py-0.5 text-[9px] font-bold leading-none shadow-xs">
          同曲
        </span>
      )}
      {isPartial && (
        <span className="pointer-events-none absolute bottom-1 right-1 rounded-[3px] bg-amber-500/95 text-white px-1 py-0.5 text-[9px] font-bold leading-none font-mono shadow-xs">
          {item.matchedTracks}/{item.countedTracks}
        </span>
      )}
      {isUploaded && (
        <span className="pointer-events-none absolute bottom-1 right-1 rounded-[3px] bg-blue-600/95 text-white px-1 py-0.5 text-[9px] font-bold leading-none shadow-xs">
          待同步
        </span>
      )}
      {isUpcoming && (
        <span className="pointer-events-none absolute bottom-1 right-1 rounded-[3px] bg-slate-700/90 text-white px-1 py-0.5 text-[9px] font-medium leading-none shadow-xs">
          未发售
        </span>
      )}

      {/* 悬停快速上传角标（仅未完整专辑） */}
      {!isComplete && (
        <button
          type="button"
          onClick={(e) => {
            e.preventDefault()
            e.stopPropagation()
            onUpload(item)
          }}
          title="一键上传本盘"
          className="absolute top-1 right-1 opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity rounded bg-slate-900/85 hover:bg-primary text-white p-1 shadow"
        >
          <Upload className="h-3 w-3" />
        </button>
      )}
    </div>
  )
})

const DetailedCard = memo(function DetailedCard({
  item,
  onUpload,
}: {
  item: ReleaseSummary
  onUpload: (item: ReleaseSummary) => void
}) {
  return (
    <article className="group flex flex-col rounded-xl border bg-white dark:bg-slate-900 overflow-hidden shadow-2xs hover:shadow-md transition-all">
      <div className="relative aspect-square w-full overflow-hidden bg-slate-100 dark:bg-slate-800">
        <Link href={`/discography/${encodeURIComponent(item.slug)}`} className="block w-full h-full">
          <CoverImage
            releaseSlug={item.slug}
            hasCover={Boolean(item.coverImageUrl)}
            coverUrl={item.coverImageUrl}
            alt={item.title}
            fallbackLabel={item.catalogNumbers[0] || item.brandLabel}
            className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.04]"
            iconClassName="h-10 w-10 opacity-60"
          />
        </Link>
        <div className="absolute top-2 right-2 pointer-events-none">
          <CoverageStatusBadge
            status={item.status}
            compact
            fraction={item.status === "partial" ? `${item.matchedTracks}/${item.countedTracks}` : undefined}
          />
        </div>
      </div>
      <div className="flex flex-1 flex-col justify-between p-3 gap-2">
        <div className="space-y-1">
          <div className="flex items-center justify-between text-[11px] text-slate-500 font-mono">
            <span>{formatJpDate(item.releaseDate) || "未定"}</span>
            {item.catalogNumbers[0] && <span className="truncate max-w-[100px]">{item.catalogNumbers[0]}</span>}
          </div>
          <Link
            href={`/discography/${encodeURIComponent(item.slug)}`}
            className="block text-[13px] font-semibold leading-snug text-slate-900 dark:text-slate-100 hover:text-primary line-clamp-2"
          >
            {item.title}
          </Link>
        </div>
        <div className="flex items-center justify-between pt-1 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-500">
          <span>
            {item.matchedTracks}/{item.countedTracks} 曲
          </span>
          {item.status !== "complete" && (
            <button
              type="button"
              onClick={() => onUpload(item)}
              className="inline-flex items-center gap-0.5 text-primary font-medium hover:underline"
            >
              <Upload className="h-3 w-3" />
              上传
            </button>
          )}
        </div>
      </div>
    </article>
  )
})

function FloatingHoverPreview({
  register,
}: {
  register: (setter: (item: ReleaseSummary | null) => void) => () => void
}) {
  const [hoveredItem, setHoveredItem] = useState<ReleaseSummary | null>(null)

  useEffect(() => {
    return register(setHoveredItem)
  }, [register])

  if (!hoveredItem) return null

  return (
    <div className="pointer-events-none fixed bottom-4 left-1/2 -translate-x-1/2 z-40 w-[92vw] max-w-3xl">
      <div className="rounded-xl border bg-slate-900/95 text-white shadow-xl backdrop-blur-md px-4 py-2.5 flex items-center gap-3">
        {hoveredItem.coverImageUrl && (
          <div className="h-11 w-11 rounded overflow-hidden shrink-0 border border-white/15">
            <CoverImage
              releaseSlug={hoveredItem.slug}
              hasCover={Boolean(hoveredItem.coverImageUrl)}
              coverUrl={hoveredItem.coverImageUrl}
              alt=""
              compactFallback
              iconClassName="h-4 w-4 opacity-50"
            />
          </div>
        )}
        <div className="flex-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-300">
            <span className="font-mono">{formatJpDate(hoveredItem.releaseDate) || "発売日未定"}</span>
            {hoveredItem.catalogNumbers[0] && (
              <code className="bg-white/10 px-1.5 py-0.5 rounded">{hoveredItem.catalogNumbers[0]}</code>
            )}
            <span>■ {hoveredItem.series}</span>
            <span>
              曲目 {hoveredItem.matchedTracks}/{hoveredItem.countedTracks}
            </span>
            {hoveredItem.relatedAltTracks > 0 && (
              <span className="inline-flex items-center gap-0.5 text-violet-300">
                <Radio className="h-3 w-3" />
                站内有 {hoveredItem.relatedAltTracks} 首同曲
              </span>
            )}
          </div>
          <p className="text-sm font-semibold truncate mt-0.5">{hoveredItem.title}</p>
        </div>
        <CoverageStatusBadge status={hoveredItem.status} compact />
      </div>
    </div>
  )
}

interface SeriesShelfGroup {
  seriesName: string
  items: ReleaseSummary[]
  completeCount: number
  missingCount: number
  latestDate: string
  earliestDate: string
}

interface BrandShelfSection {
  brand: BrandKey
  brandLabel: string
  totalCount: number
  completeCount: number
  mediaSections: Array<{
    mediaType: MediaType
    shelves: SeriesShelfGroup[]
  }>
}

const VALID_STATUS_SET = new Set(STATUS_FILTERS.map((s) => s.value))
const VALID_VIEW_MODES = new Set(["shelf", "cards", "list"])
const VALID_SORTS = new Set(["release_date_desc", "release_date_asc"])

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

  const initialBrand = searchParams.get("brand") || "all"
  const initialStatusRaw = searchParams.get("status") || "all"
  const initialStatus = VALID_STATUS_SET.has(initialStatusRaw) ? initialStatusRaw : "all"
  const initialYear = searchParams.get("year") || "all"
  const initialSortRaw = searchParams.get("sort") || "release_date_desc"
  const initialSort = VALID_SORTS.has(initialSortRaw) ? initialSortRaw : "release_date_desc"
  const initialIgnoreOptional = searchParams.get("opt") !== "0"
  const initialIncludeVideo = searchParams.get("video") === "1"
  const initialViewRaw = searchParams.get("view") || "shelf"
  const initialView = (VALID_VIEW_MODES.has(initialViewRaw) ? initialViewRaw : "shelf") as
    | "shelf"
    | "cards"
    | "list"
  const initialQuery = searchParams.get("q") || ""

  const [brand, setBrand] = useState<string>(initialBrand)
  const [status, setStatus] = useState<string>(initialStatus)
  const [year, setYear] = useState<string>(initialYear)
  const [sort, setSort] = useState<string>(initialSort)
  const [ignoreOptional, setIgnoreOptional] = useState<boolean>(initialIgnoreOptional)
  const [includeVideo, setIncludeVideo] = useState<boolean>(initialIncludeVideo)
  const [viewMode, setViewMode] = useState<"shelf" | "cards" | "list">(initialView)
  const [searchInput, setSearchInput] = useState<string>(initialQuery)
  const [debouncedQuery, setDebouncedQuery] = useState<string>(initialQuery)

  const hoverSetterRef = useRef<((item: ReleaseSummary | null) => void) | null>(null)
  const registerHoverSetter = useCallback((setter: (item: ReleaseSummary | null) => void) => {
    hoverSetterRef.current = setter
    return () => {
      if (hoverSetterRef.current === setter) hoverSetterRef.current = null
    }
  }, [])
  const handleHoverItem = useCallback((item: ReleaseSummary | null) => {
    hoverSetterRef.current?.(item)
  }, [])
  const [uploadTarget, setUploadTarget] = useState<UploadModalTarget | null>(null)

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(searchInput.trim())
    }, 220)
    return () => clearTimeout(timer)
  }, [searchInput])

  // 将当前筛选与视图状态同步到 URL，刷新后自动保持
  useEffect(() => {
    replaceUrlQuery({
      brand: brand !== "all" ? brand : null,
      status: status !== "all" ? status : null,
      year: year !== "all" ? year : null,
      sort: sort !== "release_date_desc" ? sort : null,
      view: viewMode !== "shelf" ? viewMode : null,
      q: debouncedQuery || null,
      opt: !ignoreOptional ? "0" : null,
      video: includeVideo ? "1" : null,
    })
    rememberCurrentListUrl()
  }, [brand, status, year, sort, viewMode, debouncedQuery, ignoreOptional, includeVideo])

  // 响应浏览器前进/后退恢复 URL 状态
  useEffect(() => {
    const onPopState = () => {
      const sp = new URLSearchParams(window.location.search)
      const tab = sp.get("tab")
      if (tab && tab !== "discography") return
      setBrand(sp.get("brand") || "all")
      const st = sp.get("status") || "all"
      setStatus(VALID_STATUS_SET.has(st) ? st : "all")
      setYear(sp.get("year") || "all")
      const so = sp.get("sort") || "release_date_desc"
      setSort(VALID_SORTS.has(so) ? so : "release_date_desc")
      setIgnoreOptional(sp.get("opt") !== "0")
      setIncludeVideo(sp.get("video") === "1")
      const vm = sp.get("view") || "shelf"
      setViewMode((VALID_VIEW_MODES.has(vm) ? vm : "shelf") as "shelf" | "cards" | "list")
      const q = sp.get("q") || ""
      setSearchInput(q)
      setDebouncedQuery(q)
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
        sort,
        q: debouncedQuery,
        ignoreOptional: String(ignoreOptional),
        includeVideo: String(includeVideo),
        compact: "1",
        page: "1",
        pageSize: "2000",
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
  }, [brand, status, year, sort, debouncedQuery, ignoreOptional, includeVideo])

  useEffect(() => {
    const controller = new AbortController()
    loadSummary(controller.signal)
    return () => controller.abort()
  }, [loadSummary])

  useEffect(() => {
    const controller = new AbortController()
    loadList(controller.signal)
    return () => controller.abort()
  }, [loadList])

  const handleRefreshAll = () => {
    loadSummary()
    loadList()
  }

  const openUploadForItem = useCallback((item: ReleaseSummary) => {
    setUploadTarget({
      releaseSlug: item.slug,
      title: item.title,
      releaseDate: item.releaseDate,
      catalogNumber: item.catalogNumbers[0],
      recommendedFolder: item.recommendedUploadFolder,
    })
  }, [])

  // 构建官网式层级：品牌 -> 媒体类型(CD/DIGITAL/Blu-ray) -> 系列书架(内部按发售日 01->02->03 升序排列)
  const brandShelfSections = useMemo<BrandShelfSection[]>(() => {
    const brandOrder = summary?.brands.map((b) => b.brand) || []
    const byBrand = new Map<BrandKey, ReleaseSummary[]>()
    for (const item of listData.items) {
      const arr = byBrand.get(item.brand)
      if (arr) arr.push(item)
      else byBrand.set(item.brand, [item])
    }

    const orderedBrands: BrandKey[] = [
      ...brandOrder.filter((b) => byBrand.has(b)),
      ...Array.from(byBrand.keys()).filter((b) => !brandOrder.includes(b)),
    ]

    return orderedBrands.map((bKey) => {
      const items = byBrand.get(bKey) || []
      const byMedia = new Map<MediaType, ReleaseSummary[]>()
      for (const it of items) {
        const arr = byMedia.get(it.mediaType)
        if (arr) arr.push(it)
        else byMedia.set(it.mediaType, [it])
      }

      const mediaSections = MEDIA_SECTION_ORDER.filter((m) => byMedia.has(m)).map((mType) => {
        const mItems = byMedia.get(mType) || []
        const bySeries = new Map<string, ReleaseSummary[]>()
        for (const it of mItems) {
          const sName = it.series || "OTHER"
          const arr = bySeries.get(sName)
          if (arr) arr.push(it)
          else bySeries.set(sName, [it])
        }

        const shelves: SeriesShelfGroup[] = Array.from(bySeries.entries()).map(([seriesName, sItems]) => {
          // 同系列内按发售日升序 + 标题自然序，还原官网 01, 02, 03... 从左到右陈列
          const sortedItems = [...sItems].sort((a, b) => {
            const dCmp = (a.releaseDate || "9999-99-99").localeCompare(b.releaseDate || "9999-99-99")
            if (dCmp !== 0) return dCmp
            return a.title.localeCompare(b.title, "ja", { numeric: true })
          })
          const dates = sortedItems.map((x) => x.releaseDate).filter(Boolean)
          return {
            seriesName,
            items: sortedItems,
            completeCount: sortedItems.filter((x) => x.status === "complete" || x.status === "uploaded").length,
            missingCount: sortedItems.filter((x) => ["missing", "missing_with_alt", "partial"].includes(x.status)).length,
            earliestDate: dates[0] || "9999-99-99",
            latestDate: dates[dates.length - 1] || "0000-00-00",
          }
        })

        // 系列间排序：按用户选择（新→旧 或 旧→新，官网默认可按旧→新或新→旧）
        shelves.sort((a, b) => {
          if (sort === "release_date_asc") {
            return a.earliestDate.localeCompare(b.earliestDate)
          }
          return b.latestDate.localeCompare(a.latestDate)
        })

        return { mediaType: mType, shelves }
      })

      return {
        brand: bKey,
        brandLabel: items[0]?.brandLabel || bKey,
        totalCount: items.length,
        completeCount: items.filter((x) => x.status === "complete" || x.status === "uploaded").length,
        mediaSections,
      }
    })
  }, [listData.items, summary?.brands, sort])

  return (
    <div className="space-y-4 pb-16">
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
            <code>scraper/imas_discography_aggregator.py --sqlite ./data/catalog.db</code> 生成目录库。
          </AlertDescription>
        </Alert>
      )}

      {/* 顶部紧凑品牌栏 + 状态图例 */}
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

          <div className="flex items-center gap-2">
            {/* 状态视觉图例 */}
            <div className="hidden lg:flex items-center gap-2.5 text-[11px] text-slate-500 mr-1">
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-xs bg-emerald-500" />
                已收录
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-xs bg-amber-400" />
                部分
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-xs bg-violet-500" />
                有同曲
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-xs bg-rose-500" />
                缺失(灰暗)
              </span>
            </div>

            <Button variant="outline" size="sm" onClick={handleRefreshAll} className="h-7 px-2.5 gap-1 text-xs">
              <RefreshCw className="h-3 w-3" />
              刷新
            </Button>
          </div>
        </div>

        {/* 品牌切换条 */}
        {summary && (
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setBrand("all")}
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold transition-all border ${
                brand === "all"
                  ? "bg-slate-900 text-white border-slate-900 dark:bg-white dark:text-slate-900 dark:border-white"
                  : "bg-slate-50 text-slate-700 border-slate-200 hover:border-slate-300 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700"
              }`}
            >
              ALL
              <span className="opacity-70 font-mono text-[11px]">{summary.totals.total}</span>
            </button>

            {summary.brands.map((b) => {
              const selected = brand === b.brand
              return (
                <button
                  key={b.brand}
                  type="button"
                  onClick={() => setBrand(selected ? "all" : b.brand)}
                  className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium transition-all border ${
                    selected
                      ? "bg-slate-900 text-white border-slate-900 dark:bg-white dark:text-slate-900 dark:border-white"
                      : "bg-white text-slate-700 border-slate-200 hover:border-slate-300 dark:bg-slate-800/70 dark:text-slate-200 dark:border-slate-700"
                  }`}
                >
                  <span className={`h-2 w-2 rounded-full ${BRAND_ACCENT_DOT[b.brand] || "bg-slate-400"}`} />
                  <span>{b.label}</span>
                  <span className="opacity-65 font-mono text-[11px]">{b.completionRate}%</span>
                </button>
              )
            })}
          </div>
        )}

        {/* 筛选 & 视图工具栏 */}
        <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-slate-100 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-1">
            {STATUS_FILTERS.map((sf) => (
              <button
                key={sf.value}
                type="button"
                onClick={() => setStatus(sf.value)}
                className={`rounded-md px-2 py-1 text-xs font-medium transition-colors border ${
                  status === sf.value
                    ? "bg-primary text-primary-foreground border-primary"
                    : "bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-slate-300"
                }`}
              >
                {sf.label}
              </button>
            ))}
          </div>

          <div className="relative flex-1 min-w-[200px]">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <Input
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="搜系列、专辑、品番、曲名..."
              className="pl-8 h-8 text-xs bg-slate-50/70 dark:bg-slate-800"
            />
          </div>

          <select
            value={year}
            onChange={(e) => setYear(e.target.value)}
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
            onChange={(e) => setSort(e.target.value)}
            aria-label="系列排序"
            className="h-8 rounded-md border border-input bg-white dark:bg-slate-900 px-2 text-xs"
          >
            <option value="release_date_desc">系列：新 → 旧</option>
            <option value="release_date_asc">系列：旧 → 新（官网时间序）</option>
          </select>

          <label className="inline-flex items-center gap-1 text-xs text-slate-600 dark:text-slate-300 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={ignoreOptional}
              onChange={(e) => setIgnoreOptional(e.target.checked)}
              className="rounded border-input"
            />
            忽略伴奏/剧
          </label>

          <label className="inline-flex items-center gap-1 text-xs text-slate-600 dark:text-slate-300 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={includeVideo}
              onChange={(e) => setIncludeVideo(e.target.checked)}
              className="rounded border-input"
            />
            含BD/DVD
          </label>

          <div className="inline-flex rounded-md border bg-slate-50 dark:bg-slate-800 p-0.5 ml-auto">
            <button
              type="button"
              onClick={() => setViewMode("shelf")}
              title="官方书架视图（按系列分组）"
              className={`rounded px-2 py-1 text-xs inline-flex items-center gap-1 transition-colors ${
                viewMode === "shelf"
                  ? "bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-2xs font-medium"
                  : "text-slate-500 hover:text-slate-800"
              }`}
            >
              <Library className="h-3.5 w-3.5" />
              书架
            </button>
            <button
              type="button"
              onClick={() => setViewMode("cards")}
              title="详细封面卡片"
              className={`rounded px-2 py-1 text-xs inline-flex items-center gap-1 transition-colors ${
                viewMode === "cards"
                  ? "bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-2xs font-medium"
                  : "text-slate-500 hover:text-slate-800"
              }`}
            >
              <LayoutGrid className="h-3.5 w-3.5" />
              卡片
            </button>
            <button
              type="button"
              onClick={() => setViewMode("list")}
              title="紧凑列表"
              className={`rounded px-2 py-1 text-xs inline-flex items-center gap-1 transition-colors ${
                viewMode === "list"
                  ? "bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-2xs font-medium"
                  : "text-slate-500 hover:text-slate-800"
              }`}
            >
              <List className="h-3.5 w-3.5" />
              列表
            </button>
          </div>
        </div>
      </section>

      {/* 主体展示区 */}
      {isLoadingList ? (
        <div className="rounded-xl border bg-white dark:bg-slate-900 p-8 space-y-6 animate-pulse">
          {Array.from({ length: 3 }).map((_, idx) => (
            <div key={idx} className="space-y-2.5">
              <div className="h-4 w-48 bg-slate-200 dark:bg-slate-800 rounded" />
              <div className="flex flex-wrap gap-2">
                {Array.from({ length: 8 }).map((__, j) => (
                  <div key={j} className="w-[100px] h-[100px] bg-slate-200 dark:bg-slate-800 rounded" />
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : listData.items.length === 0 ? (
        <div className="rounded-xl border bg-white dark:bg-slate-900 py-20 text-center text-sm text-slate-500">
          当前筛选条件下没有匹配的发行物
        </div>
      ) : viewMode === "shelf" ? (
        /* ================= 官方 Discography 系列书架视图 ================= */
        <div className="space-y-6">
          {brandShelfSections.map((bSec) => (
            <section
              key={bSec.brand}
              className="rounded-xl border bg-white dark:bg-slate-900 overflow-hidden shadow-2xs"
            >
              {/* 仅在看 ALL 时显示品牌横幅标题，选定单一品牌时更贴近官网纯净单品牌墙 */}
              {brand === "all" && (
                <div className="flex items-center justify-between px-4 py-2.5 border-b bg-slate-50/80 dark:bg-slate-800/60">
                  <button
                    type="button"
                    onClick={() => setBrand(bSec.brand)}
                    className="inline-flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white hover:text-primary"
                  >
                    <span className={`h-2.5 w-2.5 rounded-full ${BRAND_ACCENT_DOT[bSec.brand]}`} />
                    <span>{bSec.brandLabel}</span>
                  </button>
                  <span className="text-xs text-slate-500 font-mono">
                    {bSec.completeCount} / {bSec.totalCount}
                  </span>
                </div>
              )}

              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {bSec.mediaSections.map((mSec) => (
                  <div key={mSec.mediaType} className="flex flex-col sm:flex-row">
                    {/* 左侧经典官方 CD / DIGITAL / Blu-ray 灰底竖栏 */}
                    <div className="sm:w-20 md:w-24 shrink-0 bg-slate-200/75 dark:bg-slate-800/80 px-3 py-2 sm:py-5 flex sm:flex-col items-center sm:items-start justify-between sm:justify-start border-b sm:border-b-0 sm:border-r border-slate-200 dark:border-slate-700">
                      <span className="text-sm sm:text-base font-extrabold tracking-wider text-slate-500 dark:text-slate-300">
                        {MEDIA_SECTION_LABELS[mSec.mediaType]}
                      </span>
                      <span className="text-[11px] font-mono text-slate-400 sm:mt-1">
                        {mSec.shelves.reduce((acc, s) => acc + s.items.length, 0)}
                      </span>
                    </div>

                    {/* 右侧按系列紧密陈列的封面书架 */}
                    <div className="flex-1 min-w-0 p-4 sm:p-5 space-y-5">
                      {mSec.shelves.map((shelf) => (
                        <div
                          key={shelf.seriesName}
                          className="space-y-2"
                          style={{ contentVisibility: "auto", containIntrinsicSize: "auto 148px" }}
                        >
                          {/* 官网同款：■系列名 + 双横线 + 系列收录进度 */}
                          <div className="flex items-center gap-2">
                            <h3 className="text-xs sm:text-[13px] font-bold tracking-tight text-slate-800 dark:text-slate-100 shrink-0">
                              <span className="text-slate-400 mr-1">■</span>
                              {shelf.seriesName}
                            </h3>
                            <div className="flex-1 h-[3px] border-t border-b border-slate-400/60 dark:border-slate-600/70" />
                            <span
                              className={`text-[11px] font-mono shrink-0 ${
                                shelf.missingCount === 0
                                  ? "text-emerald-600 dark:text-emerald-400 font-semibold"
                                  : "text-slate-500 dark:text-slate-400"
                              }`}
                            >
                              {shelf.completeCount}/{shelf.items.length}
                            </span>
                          </div>

                          {/* 紧密方图陈列行 */}
                          <div className="flex flex-wrap gap-1.5 sm:gap-2">
                            {shelf.items.map((item) => (
                              <ShelfJacketTile
                                key={item.slug}
                                item={item}
                                onHover={handleHoverItem}
                                onUpload={openUploadForItem}
                              />
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>
      ) : viewMode === "cards" ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
          {listData.items.map((item) => (
            <DetailedCard key={item.slug} item={item} onUpload={openUploadForItem} />
          ))}
        </div>
      ) : (
        <div className="rounded-xl border bg-white dark:bg-slate-900 overflow-hidden divide-y">
          {listData.items.map((item) => (
            <div
              key={item.slug}
              className="flex flex-col sm:flex-row sm:items-center gap-3 px-4 py-2.5 hover:bg-slate-50 dark:hover:bg-slate-800/40"
            >
              <Link href={`/discography/${encodeURIComponent(item.slug)}`} className="shrink-0 h-11 w-11 rounded overflow-hidden border block">
                <CoverImage
                  releaseSlug={item.slug}
                  hasCover={Boolean(item.coverImageUrl)}
                  coverUrl={item.coverImageUrl}
                  alt={item.title}
                  compactFallback
                  iconClassName="h-4 w-4 opacity-50"
                />
              </Link>
              <div className="flex-1 min-w-0">
                <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                  <BrandBadge brand={item.brand} label={item.brandLabel} />
                  <span>■ {item.series}</span>
                  {item.catalogNumbers[0] && <code>{item.catalogNumbers[0]}</code>}
                  <span className="font-mono">{formatJpDate(item.releaseDate)}</span>
                </div>
                <Link
                  href={`/discography/${encodeURIComponent(item.slug)}`}
                  className="block text-sm font-medium text-slate-900 dark:text-slate-100 hover:text-primary truncate"
                >
                  {item.title}
                </Link>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className="text-xs text-slate-500 font-mono">
                  {item.matchedTracks}/{item.countedTracks}
                </span>
                <CoverageStatusBadge status={item.status} compact />
                {item.status !== "complete" && (
                  <Button size="sm" variant="outline" className="h-7 text-xs gap-1" onClick={() => openUploadForItem(item)}>
                    <Upload className="h-3 w-3" />
                    上传
                  </Button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* 底部悬浮状态预览条（独立订阅悬停状态，避免 1200+ 封面书架重渲染） */}
      {viewMode === "shelf" && <FloatingHoverPreview register={registerHoverSetter} />}

      <ReleaseUploadModal
        target={uploadTarget}
        onClose={() => setUploadTarget(null)}
        onUploadComplete={() => handleRefreshAll()}
      />
    </div>
  )
}
