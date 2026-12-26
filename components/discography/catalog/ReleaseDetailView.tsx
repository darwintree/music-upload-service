'use client'

import { useState } from "react"
import { ExternalLink, Pencil } from "lucide-react"
import type { OfficialReleaseDetail, OfficialTrack } from "@/lib/discography/catalog-core"
import type { CoverUrlResolver, ReleaseDetailExtensions } from "./types"
import { CoverImage } from "./CoverImage"
import { BrandBadge, formatJpDate } from "./BrandBadge"

const roles = { artists: "歌", performers: "声优", lyricists: "作詞", composers: "作曲", arrangers: "編曲" }
const fields = Object.keys(roles) as (keyof typeof roles)[]

const rawFields = [
  ["artists", "rawArtists"], ["lyricists", "rawLyricists"],
  ["composers", "rawComposers"], ["arrangers", "rawArrangers"]
] as const

type CreditField = typeof rawFields[number][number]

function rawCredits(item: Partial<Pick<OfficialTrack, CreditField>>) {
  const rows = rawFields.flatMap(([field, rawField]) => {
    const raw = item[rawField]
    const names = item[field] ?? []
    if (!raw || (raw.length === names.length && raw.every((name, i) => name === names[i]))) return []
    return <div key={field}>{roles[field]} · {raw.join(" | ") || "—"}</div>
  })
  return rows.length ? <div className="mt-2 whitespace-pre-wrap break-words border-l-2 border-slate-400/40 pl-3 text-xs opacity-70">
    <div>官网原始文本</div>
    {rows}
  </div> : null
}

export interface ReleaseDetailViewProps<D extends OfficialReleaseDetail = OfficialReleaseDetail, T extends OfficialTrack = D["tracks"][number]> {
  detail: D & { tracks: T[] }
  hideExternalLinks?: boolean
  coverUrlResolver?: CoverUrlResolver
  onSelectCreator?: (name: string) => void
  showOptional?: boolean
  onShowOptionalChange?: (show: boolean) => void
  extensions?: ReleaseDetailExtensions<D, T>
}

export function ReleaseDetailView<D extends OfficialReleaseDetail, T extends OfficialTrack = D["tracks"][number]>({
  detail, hideExternalLinks = false, coverUrlResolver, onSelectCreator, showOptional: controlledShowOptional, onShowOptionalChange, extensions: ext = {}
}: ReleaseDetailViewProps<D,T>) {
  const [localShowOptional, setLocalShowOptional] = useState(true)
  const [showRaw, setShowRaw] = useState(false)
  const showOptional = controlledShowOptional ?? localShowOptional
  const setShowOptional = (next: boolean) => {
    setLocalShowOptional(next)
    onShowOptionalChange?.(next)
  }
  const tracks: T[] = detail.tracks
  const visible = tracks.filter(t => showOptional || !(t.isOptional || t.isDrama || t.isOffVocal))
  const edit = !hideExternalLinks && ext.editCsvUrlBuilder?.(detail)
  const links = [...new Set([detail.url, ...detail.alternateUrls])].filter(url => /^https?:\/\//i.test(url))
  const metadata = [
    ["系列", detail.series], ["厂牌", detail.label], ["品番", detail.catalogNumbers.join(" / ")],
    ["发行日", formatJpDate(detail.releaseDate) || detail.releaseDateRaw],
    ["价格", detail.priceJpy == null ? "" : "¥" + detail.priceJpy.toLocaleString("ja-JP")]
  ]

  function credits(items: OfficialTrack[], release?: OfficialReleaseDetail) {
    return fields.map(field => {
      const summary = field === "artists" || field === "performers" ? release?.[field] : undefined
      const names = new Set([...(summary ?? []), ...items.flatMap(t => t[field] ?? [])])
      const uncurated = new Set(field === "artists"
        ? items.flatMap(t => t.artistsUncurated ? t.artists : [])
        : [])
      const chip = "rounded-md bg-sky-500/10 px-2 py-1 text-xs"
      return names.size > 0 && <div key={field} className="mt-2 flex items-baseline gap-2">
        <span className="w-7 shrink-0 text-xs sm:w-9 opacity-70">{roles[field]}</span>
        <div className="flex min-w-0 flex-wrap gap-1.5 [overflow-wrap:anywhere]">
          {Array.from(names, name => uncurated.has(name)
            ? <span key={name} className="rounded-md border border-dashed border-amber-500/60 bg-amber-500/10 px-2 py-1 text-xs">
                {name} <span className="opacity-70">未规范化</span>
              </span>
            : onSelectCreator
            ? <button key={name} type="button" className={chip + " hover:bg-sky-500/25"} onClick={() => onSelectCreator(field === "performers" ? name.replace(/\s+\([^()]*\)$/, "") : name)}>{name}</button>
            : <span key={name} className={chip}>{name}</span>)}
        </div>
      </div>
    })
  }

  const releaseCreditRows = credits(tracks, detail).filter(Boolean)
  const releaseRaw = rawCredits(detail)
  const trackRaw = new Map(tracks.map(track => [track, rawCredits(track)]))
  const hasRaw = releaseRaw !== null || tracks.some(track => trackRaw.get(track))

  return <article className="space-y-4 sm:space-y-6">
    <header className="flow-root sm:flex sm:items-start sm:gap-6">
      <div className="float-left mr-4 mb-2 aspect-square w-28 shrink-0 overflow-hidden rounded-xl shadow-md min-[400px]:max-sm:w-32 sm:float-none sm:m-0 sm:w-56 sm:shadow-lg">
        <CoverImage slug={detail.slug} title={detail.title} coverUrl={detail.coverImageUrl} coverUrlResolver={coverUrlResolver} />
      </div>
      <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <BrandBadge brand={detail.brand} label={detail.brandLabel} />{detail.mediaType}
          {ext.renderHeaderBadges?.(detail)}
        </div>
        <h2 className="mt-2 text-lg leading-snug font-bold sm:mt-3 sm:text-2xl">{detail.title}</h2>
        <dl className="clear-left space-y-1 pt-2 text-sm sm:pt-3">
          {metadata.map(([label, value]) => value && <div key={label} className="flex gap-3">
            <dt className="w-11 shrink-0 opacity-60 sm:w-14">{label}</dt><dd>{value}</dd>
          </div>)}
        </dl>
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-sky-700 dark:text-sky-300">
          {!hideExternalLinks && links.map((url, i) => <a key={url} href={url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 hover:underline">
            <ExternalLink size={14} />官方页面 {links.length > 1 && i + 1}
          </a>)}
          {edit && <a href={edit} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 hover:underline"><Pencil size={14}/>纠错 / Edit CSV</a>}
          {ext.renderHeaderActions?.(detail)}
        </div>
      </div>
    </header>
    {(releaseCreditRows.length > 0 || (showRaw && releaseRaw)) && <section className="rounded-xl border border-slate-400/30 p-3 sm:p-4">
      <h3 className="font-bold">演唱与制作</h3>
      {releaseCreditRows}
      {showRaw && releaseRaw}
    </section>}
    {ext.renderExtraSections?.(detail)}
    <section>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-lg font-bold">收录曲目 · {visible.length} / {tracks.length}</h3>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
          {hasRaw && <label className="inline-flex min-h-8 items-center gap-1.5"><input type="checkbox" checked={showRaw} onChange={e => setShowRaw(e.target.checked)} /> 显示官网原始文本</label>}
          <label className="inline-flex min-h-8 items-center gap-1.5"><input type="checkbox" checked={showOptional} onChange={e => setShowOptional(e.target.checked)} /> 显示 Off Vocal / Drama 等附加曲目</label>
        </div>
      </div>
      {visible.map(track => <div key={track.id} className="mt-3 flex gap-2 border-t border-slate-400/30 pt-3 sm:mt-4 sm:gap-4 sm:pt-4">
        <span className="w-8 shrink-0 text-center text-[11px] leading-tight tabular-nums opacity-70 sm:w-auto sm:text-xs">
          <span className="hidden sm:inline">DISC </span><span className="sm:hidden">D</span>{track.disc}<br/>
          {String(track.number ?? "—").padStart(2,"0")}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-start gap-2">
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2 [overflow-wrap:anywhere]">
              <strong>{track.title}</strong>
              {track.isOffVocal && <small className="rounded bg-slate-500/15 px-1.5 py-0.5 text-[11px] font-medium">Off Vocal</small>}
              {track.isDrama && <small className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[11px] font-medium">Drama</small>}
              {ext.renderTrackStatus?.(track, detail)}
            </div>
            {ext.renderTrackActions?.(track, detail)}
          </div>
          {credits([track])}
          {showRaw && trackRaw.get(track)}
          {ext.renderTrackExtras?.(track, detail)}
        </div>
      </div>)}
    </section>
  </article>
}
