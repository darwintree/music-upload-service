"use client"

import { useState, useEffect, useCallback } from "react"
import Link from "next/link"
import { useSearchParams } from "next/navigation"
import { replaceUrlQuery, rememberCurrentListUrl } from "@/lib/url-state"
import { Button } from "@/components/ui/button"
import { Alert, AlertDescription } from "@/components/ui/alert"
import type { RecentUpdateItem } from "@/types/discography"
import { BRAND_META, BRAND_ORDER } from "@/lib/discography/normalize"
import { BRAND_ACCENT_DOT, CoverageStatusBadge, formatJpDate } from "./status-badge"
import { CoverImage } from "./cover-image"
import { ReleaseUploadModal, type UploadModalTarget } from "./release-upload-modal"
import { Clock, Upload, RefreshCw, AlertCircle, Sparkles, Radio } from "lucide-react"

const CHANGE_TYPE_LABELS: Record<RecentUpdateItem["changeType"], string> = {
  added: "官网新增",
  tracks_updated: "曲目更新",
  metadata_updated: "详情更新",
}

const BRAND_OPTIONS = [
  { value: "all", label: "ALL" },
  ...BRAND_ORDER.map((b) => ({ value: b, label: BRAND_META[b].shortLabel })),
]

export function RecentUpdatesView() {
  const searchParams = useSearchParams()
  const [items, setItems] = useState<RecentUpdateItem[]>([])
  const [brand, setBrand] = useState(() => searchParams.get("brand") || "all")
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [uploadTarget, setUploadTarget] = useState<UploadModalTarget | null>(null)

  useEffect(() => {
    replaceUrlQuery({
      tab: "recent",
      brand: brand !== "all" ? brand : null,
    })
    rememberCurrentListUrl()
  }, [brand])

  useEffect(() => {
    const onPopState = () => {
      const sp = new URLSearchParams(window.location.search)
      if (sp.get("tab") !== "recent") return
      setBrand(sp.get("brand") || "all")
    }
    window.addEventListener("popstate", onPopState)
    return () => window.removeEventListener("popstate", onPopState)
  }, [])

  const loadUpdates = useCallback(async (signal?: AbortSignal) => {
    setIsLoading(true)
    setError(null)
    try {
      const qs = new URLSearchParams({ brand, limit: "60" })
      const res = await fetch(`/api/discography/recent?${qs}`, { signal })
      if (!res.ok) throw new Error("Failed to load recent updates")
      const data = await res.json()
      setItems(data.items || [])
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return
      console.error(err)
      setError("加载最近更新失败")
    } finally {
      if (!signal?.aborted) setIsLoading(false)
    }
  }, [brand])

  useEffect(() => {
    const controller = new AbortController()
    loadUpdates(controller.signal)
    return () => controller.abort()
  }, [loadUpdates])

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border bg-white dark:bg-slate-900 px-5 py-4 space-y-3 shadow-2xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-xl font-extrabold tracking-tight text-slate-900 dark:text-white flex items-center gap-2">
              <Sparkles className="h-5 w-5 text-primary" />
              RECENT UPDATES · 官网最近更新
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              展示官网页面最新上架或变更的唱片与数字发行，实时对照私有站点收录状态。
            </p>
          </div>
          <Button variant="outline" size="sm" onClick={() => loadUpdates()} className="h-8 gap-1.5 text-xs">
            <RefreshCw className="h-3.5 w-3.5" />
            刷新
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {BRAND_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => setBrand(opt.value)}
              className={`rounded-full px-3 py-1 text-xs font-medium transition-colors border ${
                brand === opt.value
                  ? "bg-slate-900 text-white border-slate-900 dark:bg-white dark:text-slate-900 dark:border-white"
                  : "bg-white dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-slate-300"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </section>

      {error && (
        <Alert variant="destructive">
          <AlertCircle className="h-4 w-4" />
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {isLoading ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
          {Array.from({ length: 10 }).map((_, i) => (
            <div key={i} className="rounded-xl border bg-white dark:bg-slate-900 overflow-hidden animate-pulse">
              <div className="aspect-square bg-slate-200 dark:bg-slate-800" />
              <div className="p-3 space-y-2">
                <div className="h-3 w-1/2 bg-slate-200 dark:bg-slate-800 rounded" />
                <div className="h-4 w-full bg-slate-200 dark:bg-slate-800 rounded" />
              </div>
            </div>
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-2xl border bg-white dark:bg-slate-900 py-20 text-center text-sm text-slate-500">
          暂无最近更新记录
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4 sm:gap-5">
          {items.map((u) => {
            const r = u.release
            return (
              <article
                key={u.changeId}
                className="group flex flex-col rounded-xl border bg-white dark:bg-slate-900 overflow-hidden shadow-2xs hover:shadow-md hover:border-slate-300 dark:hover:border-slate-700 transition-all"
              >
                <div className="relative aspect-square w-full overflow-hidden bg-slate-100 dark:bg-slate-800">
                  <Link href={`/discography/${encodeURIComponent(r.slug)}`} className="block w-full h-full">
                    <CoverImage
                      releaseSlug={r.slug}
                      hasCover={Boolean(r.coverImageUrl)}
                      coverUrl={r.coverImageUrl}
                      alt={r.title}
                      fallbackLabel={r.title}
                      className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.04]"
                      iconClassName="h-10 w-10 opacity-60"
                    />
                  </Link>

                  <div className="absolute top-2 left-2 flex items-center gap-1 pointer-events-none">
                    <span className="inline-flex items-center gap-1 rounded-full bg-slate-900/80 backdrop-blur-xs text-white px-2 py-0.5 text-[10px] font-medium">
                      <Clock className="h-2.5 w-2.5" />
                      {CHANGE_TYPE_LABELS[u.changeType]}
                    </span>
                  </div>

                  <div className="absolute top-2 right-2 pointer-events-none">
                    <CoverageStatusBadge status={r.status} compact />
                  </div>

                  {r.status !== "complete" && (
                    <div className="absolute bottom-2.5 right-2 opacity-0 group-hover:opacity-100 transition-opacity">
                      <Button
                        size="sm"
                        className="h-7 px-2.5 text-[11px] gap-1 shadow-md"
                        onClick={() =>
                          setUploadTarget({
                            releaseSlug: r.slug,
                            title: r.title,
                            releaseDate: r.releaseDate,
                            catalogNumber: r.catalogNumbers[0],
                            recommendedFolder: r.recommendedUploadFolder,
                          })
                        }
                      >
                        <Upload className="h-3 w-3" />
                        一键上传
                      </Button>
                    </div>
                  )}
                </div>

                <div className="flex flex-1 flex-col justify-between p-3 gap-2">
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-1 text-[11px] text-slate-500">
                      <span className="inline-flex items-center gap-1">
                        <span className={`h-1.5 w-1.5 rounded-full ${BRAND_ACCENT_DOT[r.brand] || "bg-slate-400"}`} />
                        {r.brandLabel}
                      </span>
                      <span className="font-mono">{formatJpDate(r.releaseDate || u.detectedAt.slice(0, 10))}</span>
                    </div>

                    <Link
                      href={`/discography/${encodeURIComponent(r.slug)}`}
                      className="block text-[13px] font-semibold leading-snug text-slate-900 dark:text-slate-100 hover:text-primary line-clamp-2"
                    >
                      {r.title}
                    </Link>

                    <p className="text-[11px] text-slate-500 line-clamp-1">{u.summary}</p>
                  </div>

                  <div className="flex items-center justify-between pt-1 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-500">
                    <span className="flex items-center gap-1">
                      {r.matchedTracks}/{r.countedTracks} 曲
                      {r.relatedAltTracks > 0 && (
                        <span className="inline-flex items-center gap-0.5 text-violet-600 dark:text-violet-400">
                          <Radio className="h-3 w-3" />+{r.relatedAltTracks}
                        </span>
                      )}
                    </span>
                    {r.status !== "complete" && (
                      <button
                        type="button"
                        onClick={() =>
                          setUploadTarget({
                            releaseSlug: r.slug,
                            title: r.title,
                            releaseDate: r.releaseDate,
                            catalogNumber: r.catalogNumbers[0],
                            recommendedFolder: r.recommendedUploadFolder,
                          })
                        }
                        className="text-primary font-medium hover:underline inline-flex items-center gap-0.5"
                      >
                        <Upload className="h-3 w-3" />
                        上传
                      </button>
                    )}
                  </div>
                </div>
              </article>
            )
          })}
        </div>
      )}

      <ReleaseUploadModal
        target={uploadTarget}
        onClose={() => setUploadTarget(null)}
        onUploadComplete={() => loadUpdates()}
      />
    </div>
  )
}
