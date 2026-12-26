'use client'

import { useEffect, useRef, useMemo, useState, type ReactNode } from "react"
import { LayoutGrid, List, Search } from "lucide-react"
import { BRAND_META, BRAND_ORDER, normText, type BrandKey, type MediaType, type OfficialReleaseSummary, type SeriesOrderMap } from "@/lib/discography/catalog-core"
import type { NavigationAdapter, CoverUrlResolver, DiscographyViewExtensions } from "./types"
import { BrandBadge, formatJpDate } from "./BrandBadge"
import { CoverImage } from "./CoverImage"

const emptyExtensions = {}
const media: MediaType[] = ["CD", "Digital", "Blu-ray", "DVD", "Other"]

export interface DiscographyQuery {
  brand: BrandKey | "all"
  q: string
  mediaType: MediaType | "all"
  includeVideo: boolean
  view: "shelf" | "list"
}

export function readDiscographyQuery({getSearchParam: get}: NavigationAdapter): DiscographyQuery {
  return {
    brand: BRAND_ORDER.find(key => key === get?.("brand")) ?? "all",
    q: get?.("q") ?? "",
    mediaType: media.find(type => type === get?.("mediaType")) ?? "all",
    includeVideo: get?.("video") === "1",
    view: get?.("view") === "list" ? "list" : "shelf"
  }
}

export interface DiscographyViewProps<R extends OfficialReleaseSummary = OfficialReleaseSummary> {
  releases: R[]
  navigation: NavigationAdapter
  extensions?: DiscographyViewExtensions<R>
  coverUrlResolver?: CoverUrlResolver
  hideHoverBar?: boolean
  seriesOrder?: SeriesOrderMap
  query?: DiscographyQuery
  onQueryChange?: (query: DiscographyQuery) => void
  loading?: boolean
  total?: number
  pagination?: ReactNode
}

function video(type: string) {
  return type === "Blu-ray" || type === "DVD"
}

function groupReleases<R extends OfficialReleaseSummary>(
  rows: R[],
  activeBrand: BrandKey | "all",
  seriesOrder?: SeriesOrderMap,
) {
  const groups = new Map(media.map(type => [type, new Map<string, R[]>()]))
  for (const row of rows) {
    const section = groups.get(row.mediaType)!
    const series = row.series || "未分类"
    if (!section.has(series)) section.set(series, [])
    section.get(series)!.push(row)
  }
  if (!seriesOrder) return groups

  const ordered = new Map<MediaType, Map<string, R[]>>()
  for (const [type, section] of groups) {
    const entries = Array.from(section.entries())
    if (entries.length > 1) {
      if (activeBrand !== "all") {
        const list = seriesOrder[activeBrand]?.[type]
        if (list?.length) {
          const rank = new Map(list.map((name, i) => [name, i]))
          const original = new Map(entries.map(([name], i) => [name, i]))
          entries.sort(([a], [b]) => {
            const ra = rank.get(a) ?? Number.MAX_SAFE_INTEGER
            const rb = rank.get(b) ?? Number.MAX_SAFE_INTEGER
            return ra !== rb ? ra - rb : (original.get(a)! - original.get(b)!)
          })
        }
      } else {
        const brandRank = new Map(BRAND_ORDER.map((b, i) => [b, i]))
        const original = new Map(entries.map(([name], i) => [name, i]))
        const seriesRank = (name: string, items: R[]): [number, number] => {
          let bestBrand = Number.MAX_SAFE_INTEGER
          let bestIdx = Number.MAX_SAFE_INTEGER
          for (const item of items) {
            const bi = brandRank.get(item.brand) ?? Number.MAX_SAFE_INTEGER
            const list = seriesOrder[item.brand]?.[type]
            const si = list ? list.indexOf(name) : -1
            const effSi = si === -1 ? Number.MAX_SAFE_INTEGER : si
            if (bi < bestBrand || (bi === bestBrand && effSi < bestIdx)) {
              bestBrand = bi
              bestIdx = effSi
            }
          }
          return [bestBrand, bestIdx]
        }
        const ranks = new Map(entries.map(([name, items]) => [name, seriesRank(name, items)]))
        entries.sort(([a], [b]) => {
          const [ba, sa] = ranks.get(a)!
          const [bb, sb] = ranks.get(b)!
          if (ba !== bb) return ba - bb
          if (sa !== sb) return sa - sb
          return original.get(a)! - original.get(b)!
        })
      }
    }
    ordered.set(type, new Map(entries))
  }
  return ordered
}

const viewButton = "inline-flex h-8 w-9 items-center justify-center rounded-md hover:bg-sky-500/10 aria-pressed:bg-sky-600 aria-pressed:text-white sm:h-9 sm:w-10"
const tab = "inline-flex shrink-0 items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs sm:px-3 sm:py-2 sm:text-sm hover:bg-sky-500/10 aria-pressed:bg-sky-600 aria-pressed:text-white"

export function DiscographyView<R extends OfficialReleaseSummary>({
  releases, navigation, extensions: ext = emptyExtensions, coverUrlResolver, seriesOrder, query, onQueryChange,
  hideHoverBar = false, loading, total, pagination
}: DiscographyViewProps<R>) {
  const [local, setLocal] = useState(() => readDiscographyQuery(navigation))
  const filters = query ?? local
  const {brand, q, mediaType, includeVideo, view} = filters
  const [hover, setHover] = useState<R>()
  function update(patch: Partial<DiscographyQuery>) {
    const next = {...filters, ...patch}
    if (patch.mediaType && video(patch.mediaType)) next.includeVideo = true
    if (patch.includeVideo === false && video(next.mediaType)) next.mediaType = "all"
    setLocal(next)
    setHover(undefined)
    navigation.replaceQuery?.({
      brand: next.brand === "all" ? null : next.brand,
      q: next.q || null,
      mediaType: next.mediaType === "all" ? null : next.mediaType,
      video: next.includeVideo ? "1" : null,
      view: next.view === "list" ? "list" : null
    })
    onQueryChange?.(next)
  }

  const remote = !!onQueryChange
  const index = useMemo(() => remote ? [] : releases.map(r =>
    [r.title, r.series, ...r.catalogNumbers, ...r.artists, ...(r.performers ?? []), ...(r.creators ?? [])].map(normText).join(" ")
  ), [remote, releases])
  const rows = useMemo(() => {
    if (remote) return releases
    const words = q.trim().split(/\s+/).map(normText)
    return releases.filter((r, i) =>
      (brand === "all" || brand === r.brand) &&
      (mediaType === "all" || mediaType === r.mediaType) &&
      (includeVideo || !video(r.mediaType)) &&
      words.every(word => index[i].includes(word)))
  }, [remote, releases, brand, mediaType, includeVideo, q, index])
  const [visibleCount, setVisibleCount] = useState(80)
  const sentinel = useRef<HTMLButtonElement>(null)
  const hasMore = !remote && visibleCount < rows.length
  useEffect(() => {
    setVisibleCount(80)
  }, [brand, mediaType, includeVideo, q, view])
  useEffect(() => {
    const button = sentinel.current
    if (!button || typeof IntersectionObserver === "undefined") return
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) setVisibleCount(count => count + 100)
    }, {rootMargin: "600px 0px"})
    observer.observe(button)
    return () => observer.disconnect()
  }, [hasMore, visibleCount, rows, view])
  const current = hover && rows.includes(hover) ? hover : rows[0]

  const grouped = useMemo(() => view === "shelf" ? groupReleases(rows, brand, seriesOrder) : null, [view, rows, brand, seriesOrder])

  // Keep the large jacket grid stable while the pointer moves across it.
  const results = useMemo(() => {
    function link(r: R) {
      const href = navigation.getReleaseHref(r.slug)
      return {href, onClick: (event: React.MouseEvent) => navigation.onNavigate?.(href, event)}
    }
    function cover(r: R, className?: string) {
      return <CoverImage slug={r.slug} title={r.title} coverUrl={r.coverImageUrl}
        coverUrlResolver={coverUrlResolver} className={className} />
    }
    if (view === "list") {
      const shown = remote ? rows : rows.slice(0, visibleCount)
      return shown.map(r => (
        <article key={r.slug} className="flex items-center gap-3 border-b border-slate-500/20 py-3 sm:gap-4 sm:py-4">
          <a {...link(r)} className="size-16 shrink-0 sm:size-20 overflow-hidden rounded">{cover(r)}</a>
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <BrandBadge brand={r.brand} label={r.brandLabel} />{r.mediaType} · {formatJpDate(r.releaseDate)}
              {ext.renderListRowBadges?.(r)}
            </div>
            <a {...link(r)} className="line-clamp-2 font-semibold hover:underline sm:line-clamp-none">{r.title}</a>
            <p className="line-clamp-2 text-xs opacity-70 sm:line-clamp-none">{[r.series, ...r.catalogNumbers, ...r.artists].filter(Boolean).join(" · ")}</p>
            {ext.renderListRowExtras?.(r)}
          </div>
          {ext.renderListRowActions?.(r)}
        </article>
      ))
    }
    let rendered = 0
    return Array.from(grouped!, ([type, groups]) => {
      if (!groups.size || (!remote && rendered >= visibleCount)) return null
      const visibleGroups: [string, R[]][] = []
      for (const entry of groups) {
        if (!remote && rendered >= visibleCount) break
        visibleGroups.push(entry)
        rendered += entry[1].length
      }
      if (!visibleGroups.length) return null
      return (
        <section key={type} className="my-4 sm:my-6">
          <h2 className="border-l-4 border-sky-500 pl-2 text-lg font-bold sm:pl-3 sm:text-xl">{type}</h2>
          {visibleGroups.map(([series, items]) => (
            <div key={series} className="mt-3.5 sm:mt-5 [content-visibility:auto] [contain-intrinsic-size:auto_220px]">
              <h3 className="mb-1.5 text-[13px] font-semibold sm:mb-2 sm:text-sm">{series} <span className="opacity-50">{items.length}</span></h3>
              <div className="grid grid-cols-3 gap-2 min-[360px]:grid-cols-4 sm:flex sm:flex-wrap sm:gap-2">
                {items.map(r => (
                  <div key={r.slug} onMouseEnter={() => setHover(r)} onFocus={() => setHover(r)}
                    className={`group relative aspect-square w-full overflow-hidden rounded shadow-sm transition hover:z-10 hover:scale-105 focus-within:ring-2 sm:size-[100px] ${ext.getTileRingClass?.(r) ?? ""}`}>
                    <a {...link(r)} className="block size-full" aria-label={r.title}>
                      {cover(r, ext.getTileImageClass?.(r))}
                    </a>
                    <div className="pointer-events-none absolute inset-0">{ext.renderTileOverlay?.(r)}</div>
                    {ext.renderTileHoverActions && <div className="absolute right-1 bottom-1 invisible group-focus-within:visible group-hover:visible">
                      {ext.renderTileHoverActions(r)}
                    </div>}
                  </div>
                ))}
              </div>
            </div>
          ))}
        </section>
      )
    })
  }, [rows, grouped, remote, visibleCount, view, navigation, coverUrlResolver, ext])

  return <div aria-busy={loading}>
    {ext.renderHeaderBanner?.()}
    <div className="mb-2 sm:mb-4 -mx-3 flex flex-nowrap gap-1.5 overflow-x-auto px-3 pb-1 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 [&::-webkit-scrollbar]:hidden">
      <button type="button" className={tab} aria-pressed={brand === "all"} onClick={() => update({brand:"all"})}>全部</button>
      {BRAND_ORDER.map(key => <button type="button" key={key} className={tab}
        aria-pressed={brand === key} onClick={() => update({brand:key})}>
        {BRAND_META[key].shortLabel}{ext.renderBrandStats?.(key)}
      </button>)}
    </div>
    <div className="flex flex-col gap-2 text-sm sm:flex-row sm:flex-wrap sm:items-center sm:gap-3">
      <label className="flex h-10 min-w-0 items-center sm:min-w-40 sm:flex-1 gap-2 rounded-lg border border-slate-400/50 px-3 py-2 focus-within:ring-2">
        <Search size={16} />
        <input type="search" className="min-w-0 flex-1 bg-transparent outline-none" aria-label="搜索" placeholder="标题、系列、品番、歌手、声优或创作者" value={q} onChange={e => update({q:e.target.value})} />
      </label>
      <div className="flex items-center justify-between gap-2 whitespace-nowrap text-xs sm:gap-3 sm:text-sm">
        <div className="flex items-center gap-2 sm:gap-3">
          <select aria-label="媒体类型" className="h-9 rounded-lg border border-slate-400/50 px-1.5 sm:h-10 sm:px-2" value={mediaType}
            onChange={e => update({mediaType:e.target.value as DiscographyQuery["mediaType"]})}>
            <option value="all">全部媒体</option>
            {media.map(t => <option key={t}>{t}</option>)}
          </select>
          <label className="inline-flex h-9 items-center gap-1.5">
            <input type="checkbox" checked={includeVideo} onChange={e => update({includeVideo:e.target.checked})} />
            含影像
          </label>
        </div>
        <div className="flex items-center gap-2 sm:gap-3">
          <span className="tabular-nums opacity-75" role="status">{loading ? "载入中…" : `${total ?? rows.length} 张`}</span>
          <div className="flex rounded-lg bg-slate-500/10 p-0.5">
            <button type="button" className={viewButton} aria-label="封面墙" aria-pressed={view === "shelf"} onClick={() => update({view:"shelf"})}><LayoutGrid size={17} /></button>
            <button type="button" className={viewButton} aria-label="列表" aria-pressed={view === "list"} onClick={() => update({view:"list"})}><List size={17} /></button>
          </div>
        </div>
      </div>
      {ext.renderFilterExtras?.()}
    </div>
    {!loading && !rows.length && <p className="py-12 text-center">没有符合条件的发行物</p>}
    {!hideHoverBar && view === "shelf" && current && <aside className="sticky top-2 z-20 mt-4 hidden sm:flex items-center gap-3 rounded-lg bg-slate-900/95 px-4 py-3 text-sm text-white shadow-md dark:bg-slate-700">
      <div className="min-w-0 flex-1">
        <strong className="block truncate">{current.title}</strong>
        <p className="truncate text-xs text-slate-300">{[current.brandLabel, formatJpDate(current.releaseDate), ...current.catalogNumbers, ...current.artists].filter(Boolean).join(" · ")}</p>
      </div>
      {ext.renderHoverBarExtras?.(current)}
    </aside>}
    {results}
    {hasMore && <button ref={sentinel} type="button" className="mx-auto my-4 block px-4 py-2 text-sm opacity-70 hover:opacity-100"
      onClick={() => setVisibleCount(count => count + 100)}>加载更多</button>}
    {pagination}
  </div>
}
