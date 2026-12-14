"use client"

import { useState, useEffect, useCallback } from "react"
import Link from "next/link"
import { useSearchParams } from "next/navigation"
import { replaceUrlQuery, rememberCurrentListUrl } from "@/lib/url-state"
import { Button } from "@/components/ui/button"
import { Alert, AlertDescription } from "@/components/ui/alert"
import type { RecentUpdateItem, RecentUpdateResponseItem } from "@/types/discography"
import { BRAND_META, BRAND_ORDER } from "@/lib/discography/normalize"
import { RecentUpdatesView as MetadataUpdates } from "imas-music-metadata"
import { CoverageStatusBadge, formatJpDate } from "./status-badge"
import { albumUploadTarget, useReleaseNavigation } from "./release-adapters"
import { CoverImage } from "./cover-image"
import { ReleaseUploadModal, type UploadModalTarget } from "./release-upload-modal"
import { Upload, RefreshCw, AlertCircle, Sparkles } from "lucide-react"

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
  const navigation = useReleaseNavigation()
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
      setItems((data.items || []).map((item: RecentUpdateResponseItem) => {
        const { brand, brandLabel, title } = item.release
        return { ...item, brand, brandLabel, title }
      }))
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
      {isLoading ? <p>载入中…</p> : (
        <MetadataUpdates
          navigation={navigation}
          items={items.map(item => ({ ...item, changeType: CHANGE_TYPE_LABELS[item.changeType] }))}
          extensions={{
            renderItemBadges: ({ release }) => <CoverageStatusBadge status={release.status} compact />,
            renderItemActions: ({ release }) => (
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <Link href={navigation.getReleaseHref(release.slug)} className="size-16" aria-label={release.title}>
                  <CoverImage releaseSlug={release.slug} hasCover={!!release.coverImageUrl} alt={release.title} />
                </Link>
                {formatJpDate(release.releaseDate)} · {release.matchedTracks}/{release.countedTracks} 曲
                {release.relatedAltTracks > 0 && <span>同曲 +{release.relatedAltTracks}</span>}
                <Link href={navigation.getReleaseHref(release.slug)} className="hover:underline">查看</Link>
                {release.status !== "complete" && (
                  <Button size="sm" onClick={() => setUploadTarget(albumUploadTarget(release))}>
                    <Upload />一键上传
                  </Button>
                )}
              </div>
            ),
          }}
        />
      )}

      <ReleaseUploadModal
        target={uploadTarget}
        onClose={() => setUploadTarget(null)}
        onUploadComplete={() => loadUpdates()}
      />
    </div>
  )
}
