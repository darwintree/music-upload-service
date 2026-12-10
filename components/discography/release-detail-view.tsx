"use client"

import { useState, useEffect, useCallback } from "react"
import Link from "next/link"
import { useSearchParams } from "next/navigation"
import { getLastListUrl, replaceUrlQuery } from "@/lib/url-state"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Alert, AlertDescription } from "@/components/ui/alert"
import type { ReleaseDetail, OfficialTrackView } from "@/types/discography"
import { BrandBadge, CoverageStatusBadge, formatJpDate } from "./status-badge"
import { CoverImage } from "./cover-image"
import { ReleaseUploadModal, type UploadModalTarget } from "./release-upload-modal"
import {
  ArrowLeft,
  ExternalLink,
  Upload,
  CheckCircle2,
  XCircle,
  Clock,
  Disc3,
  Folder,
  Radio,
  AlertCircle,
  RefreshCw,
} from "lucide-react"

const MATCH_METHOD_LABELS: Record<string, string> = {
  binding: "手动/上传关联",
  catalog: "品番精确命中",
  exact_title: "专辑名精确命中",
  exact_core: "核心名精确命中",
  fuzzy: "曲目+标题联合命中",
  none: "未匹配",
}

export function ReleaseDetailView({ releaseSlug }: { releaseSlug: string }) {
  const searchParams = useSearchParams()
  const [detail, setDetail] = useState<ReleaseDetail | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [showOptionalTracks, setShowOptionalTracks] = useState(() => searchParams.get("opt") !== "0")
  const [backHref, setBackHref] = useState<string>("/")
  const [uploadTarget, setUploadTarget] = useState<UploadModalTarget | null>(null)

  useEffect(() => {
    setBackHref(getLastListUrl("/"))
  }, [])

  useEffect(() => {
    replaceUrlQuery({
      opt: !showOptionalTracks ? "0" : null,
    })
  }, [showOptionalTracks])

  const loadDetail = useCallback(async (signal?: AbortSignal) => {
    setIsLoading(true)
    setError(null)
    try {
      const res = await fetch(`/api/discography/releases/${encodeURIComponent(releaseSlug)}`, { signal })
      if (res.status === 404) {
        setError("未找到该官方发行物")
        setDetail(null)
        return
      }
      if (!res.ok) throw new Error("Failed to load detail")
      setDetail(await res.json())
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return
      console.error(err)
      setError("加载专辑详情失败")
    } finally {
      if (!signal?.aborted) setIsLoading(false)
    }
  }, [releaseSlug])

  useEffect(() => {
    const controller = new AbortController()
    loadDetail(controller.signal)
    return () => controller.abort()
  }, [loadDetail])

  if (isLoading) {
    return <div className="py-20 text-center text-sm text-muted-foreground">加载专辑详情中...</div>
  }

  if (error || !detail) {
    return (
      <div className="space-y-4">
        <Button asChild variant="outline" size="sm" className="gap-1.5">
          <Link href={backHref}>
            <ArrowLeft className="h-4 w-4" />
            返回总览
          </Link>
        </Button>
        <Alert variant="destructive">
          <AlertCircle className="h-4 w-4" />
          <AlertDescription>{error || "未找到该发行物"}</AlertDescription>
        </Alert>
      </div>
    )
  }

  // Group tracks by disc
  const discMap = new Map<number, OfficialTrackView[]>()
  for (const tr of detail.tracks) {
    if (!showOptionalTracks && tr.isOptional) continue
    const list = discMap.get(tr.disc) || []
    list.push(tr)
    discMap.set(tr.disc, list)
  }
  const discs = Array.from(discMap.entries()).sort((a, b) => a[0] - b[0])

  const openAlbumUpload = () =>
    setUploadTarget({
      releaseSlug: detail.slug,
      title: detail.title,
      releaseDate: detail.releaseDate,
      catalogNumber: detail.catalogNumbers[0],
      recommendedFolder: detail.recommendedUploadFolder,
    })

  const openTrackUpload = (tr: OfficialTrackView) =>
    setUploadTarget({
      releaseSlug: detail.slug,
      title: detail.title,
      releaseDate: detail.releaseDate,
      catalogNumber: detail.catalogNumbers[0],
      recommendedFolder: detail.recommendedUploadFolder,
      trackMeta: { disc: tr.disc, number: tr.number, title: tr.title },
    })

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      <div className="flex items-center justify-between">
        <Button asChild variant="outline" size="sm" className="gap-1.5">
          <Link href={backHref}>
            <ArrowLeft className="h-4 w-4" />
            返回 Discography 总览
          </Link>
        </Button>
        <Button variant="ghost" size="sm" onClick={() => loadDetail()} className="gap-1.5">
          <RefreshCw className="h-3.5 w-3.5" />
          刷新状态
        </Button>
      </div>

      {/* 专辑头部信息（官方 Discography 单品页风格） */}
      <Card className="bg-white dark:bg-slate-900 shadow-xs">
        <CardContent className="pt-6">
          <div className="flex flex-col md:flex-row gap-6 md:gap-8">
            <div className="shrink-0 mx-auto md:mx-0">
              <div className="w-56 h-56 sm:w-64 sm:h-64 rounded-xl overflow-hidden border shadow-md bg-slate-100 dark:bg-slate-800">
                <CoverImage
                  releaseSlug={detail.slug}
                  hasCover={Boolean(detail.coverImageUrl)}
                  coverUrl={detail.coverImageUrl}
                  size="full"
                  alt={detail.title}
                  fallbackLabel={detail.catalogNumbers[0] || detail.brandLabel}
                  iconClassName="h-14 w-14 opacity-60"
                />
              </div>
            </div>

            <div className="flex-1 min-w-0 space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <BrandBadge brand={detail.brand} label={detail.brandLabel} />
                <Badge variant="outline">{detail.mediaType}</Badge>
                <CoverageStatusBadge status={detail.status} />
                {detail.series && (
                  <Badge variant="outline" className="font-normal text-muted-foreground">
                    {detail.series}
                  </Badge>
                )}
              </div>

              <h2 className="text-xl sm:text-2xl font-bold leading-snug text-slate-900 dark:text-white">
                {detail.title}
              </h2>

              <div className="grid gap-1.5 text-sm text-slate-600 dark:text-slate-300">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                  <span className="font-mono">
                    {detail.releaseDate ? `${formatJpDate(detail.releaseDate)} on sale` : detail.releaseDateRaw || "発売日未定"}
                  </span>
                  <span>{detail.label}</span>
                  {detail.priceJpy != null && <span>¥{detail.priceJpy.toLocaleString()}</span>}
                </div>
                {detail.catalogNumbers.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span>品番：</span>
                    {detail.catalogNumbers.map((c) => (
                      <code key={c} className="text-xs px-1.5 py-0.5 rounded bg-muted text-foreground">
                        {c}
                      </code>
                    ))}
                  </div>
                )}
                {detail.artists.length > 0 && (
                  <p className="text-xs line-clamp-2">艺人：{detail.artists.join("、")}</p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-2">
                <Button onClick={openAlbumUpload} className="gap-1.5">
                  <Upload className="h-4 w-4" />
                  {detail.status === "complete" ? "补充/覆盖上传" : "一键上传本盘"}
                </Button>
                <Button asChild variant="outline" size="sm" className="gap-1.5">
                  <a href={detail.url} target="_blank" rel="noopener noreferrer">
                    官方页面
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </Button>
                {detail.alternateUrls.slice(0, 2).map((alt, idx) => (
                  <Button key={alt} asChild variant="ghost" size="sm" className="gap-1 text-xs">
                    <a href={alt} target="_blank" rel="noopener noreferrer">
                      其他官方源 {idx + 1}
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </Button>
                ))}
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* 私有站点联动卡片：本盘状态 + 站内关联流媒体/他盘版本 */}
      <div className="grid gap-4 md:grid-cols-2">
        <Card className="bg-white dark:bg-slate-900">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm flex items-center gap-2">
              <Folder className="h-4 w-4 text-primary" />
              私有站点本盘收录情况
            </CardTitle>
          </CardHeader>
          <CardContent className="text-sm space-y-2">
            {detail.matchedAlbum ? (
              <>
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                  <span className="font-medium truncate">{detail.matchedAlbum.name}</span>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <Badge variant="secondary" className="font-normal">
                    {MATCH_METHOD_LABELS[detail.matchedAlbum.matchMethod] || detail.matchedAlbum.matchMethod}
                  </Badge>
                  <span>本地 {detail.matchedAlbum.songCount} 首</span>
                  {detail.matchedAlbum.catalogNum && <code>{detail.matchedAlbum.catalogNum}</code>}
                </div>
                <p className="text-xs text-muted-foreground break-all font-mono bg-muted/40 p-2 rounded">
                  {detail.matchedAlbum.samplePath}
                </p>
              </>
            ) : detail.hasUploadBinding ? (
              <div className="space-y-1.5">
                <div className="flex items-center gap-2 text-blue-600 dark:text-blue-400 font-medium">
                  <Clock className="h-4 w-4" />
                  已上传，等待 Navidrome 自动扫描入库
                </div>
                {detail.binding?.uploadFolder && (
                  <p className="text-xs text-muted-foreground font-mono">
                    上传目录：uploads{detail.binding.uploadFolder}
                  </p>
                )}
              </div>
            ) : (
              <div className="space-y-1.5">
                <p className="text-muted-foreground">Navidrome 曲库中尚未收录本张专辑。</p>
                <p className="text-xs text-muted-foreground font-mono">
                  推荐上传目录：{detail.recommendedUploadFolder}
                </p>
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="bg-white dark:bg-slate-900">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm flex items-center gap-2">
              <Radio className="h-4 w-4 text-violet-600" />
              站内关联的其他版本（流媒体 / 严格同曲目）
            </CardTitle>
            <CardDescription className="text-xs">
              仅展示与本盘曲目完全相同的录音（如先行流媒体单曲或他盘同音源），已自动排除 Solo Remix 与 LIVE 音源。
            </CardDescription>
          </CardHeader>
          <CardContent className="text-sm">
            {detail.relatedAlbumsSummary.length === 0 ? (
              <p className="text-xs text-muted-foreground">站内暂无其他流媒体或他盘同曲目版本。</p>
            ) : (
              <div className="space-y-2">
                {detail.relatedAlbumsSummary.map((ra) => (
                  <div
                    key={ra.albumId}
                    className="rounded-md border p-2.5 bg-violet-50/40 dark:bg-violet-950/20 space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-xs truncate">{ra.albumName}</span>
                      <Badge variant="outline" className="text-[11px] shrink-0">
                        {ra.relationType === "streaming_single" ? "流媒体/单曲" : "他盘同曲"} · {ra.matchedTrackCount} 首
                      </Badge>
                    </div>
                    <p className="text-[11px] text-muted-foreground font-mono truncate">
                      {ra.samplePath}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* 逐曲目对照清单 */}
      <Card className="bg-white dark:bg-slate-900">
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="text-base">
                官方曲目对照清单（主曲目 {detail.matchedTracks}/{detail.countedTracks}）
              </CardTitle>
              <CardDescription className="text-xs mt-0.5">
                每首官方曲目同时展示本盘直接收录状态与站内关联的流媒体/他盘同录音版本
              </CardDescription>
            </div>
            <label className="inline-flex items-center gap-1.5 text-xs text-muted-foreground cursor-pointer select-none">
              <input
                type="checkbox"
                checked={showOptionalTracks}
                onChange={(e) => setShowOptionalTracks(e.target.checked)}
                className="rounded border-input"
              />
              显示 Off Vocal / Drama 轨
            </label>
          </div>
        </CardHeader>

        <CardContent className="p-0">
          {discs.length === 0 ? (
            <div className="py-12 text-center text-sm text-muted-foreground">
              官方页面暂未公布曲目列表
            </div>
          ) : (
            <div className="divide-y">
              {discs.map(([discNum, discTracks]) => (
                <div key={discNum}>
                  {discs.length > 1 && (
                    <div className="bg-muted/50 px-5 py-2 text-xs font-semibold text-muted-foreground">
                      Disc {discNum}
                    </div>
                  )}
                  <div className="divide-y">
                    {discTracks.map((tr) => (
                      <div key={tr.id} className="px-5 py-3 space-y-2">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <div className="flex items-start gap-3 min-w-0">
                            <span className="text-xs font-mono text-muted-foreground w-6 pt-0.5 shrink-0">
                              {tr.number != null ? String(tr.number).padStart(2, "0") : "—"}
                            </span>
                            <div className="min-w-0 space-y-0.5">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span
                                  className={`text-sm font-medium ${
                                    tr.isOptional ? "text-muted-foreground" : "text-foreground"
                                  }`}
                                >
                                  {tr.title}
                                </span>
                                {tr.isOffVocal && (
                                  <Badge variant="outline" className="text-[10px] font-normal">
                                    Off Vocal / Inst
                                  </Badge>
                                )}
                                {tr.isDrama && (
                                  <Badge variant="outline" className="text-[10px] font-normal">
                                    Drama / Talk
                                  </Badge>
                                )}
                              </div>
                              {tr.artists.length > 0 && (
                                <p className="text-xs text-muted-foreground truncate">
                                  歌：{tr.artists.join("、")}
                                </p>
                              )}
                              {tr.matchedTrack && (
                                <p className="text-xs text-emerald-700 dark:text-emerald-400">
                                  本盘已收录：{tr.matchedTrack.title} ·{" "}
                                  <span className="uppercase font-mono">
                                    {tr.matchedTrack.suffix}
                                    {tr.matchedTrack.bitRate ? ` ${tr.matchedTrack.bitRate}k` : ""}
                                  </span>
                                </p>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0 pl-9 sm:pl-0">
                            {tr.status === "present" && (
                              <Badge className="bg-emerald-600 hover:bg-emerald-600 text-white gap-1 text-[11px] font-normal">
                                <CheckCircle2 className="h-3 w-3" />
                                已收录
                              </Badge>
                            )}
                            {tr.status === "uploaded" && (
                              <Badge className="bg-blue-600 hover:bg-blue-600 text-white gap-1 text-[11px] font-normal">
                                <Clock className="h-3 w-3" />
                                待同步
                              </Badge>
                            )}
                            {tr.status === "missing_with_alt" && (
                              <Badge className="bg-violet-600 hover:bg-violet-600 text-white gap-1 text-[11px] font-normal">
                                <Disc3 className="h-3 w-3" />
                                缺本盘 · 有同曲
                              </Badge>
                            )}
                            {tr.status === "missing" && (
                              <Badge variant="destructive" className="gap-1 text-[11px] font-normal">
                                <XCircle className="h-3 w-3" />
                                缺失
                              </Badge>
                            )}

                            {tr.status !== "present" && (
                              <Button
                                variant="outline"
                                size="sm"
                                className="h-7 text-xs gap-1"
                                onClick={() => openTrackUpload(tr)}
                              >
                                <Upload className="h-3 w-3" />
                                补传
                              </Button>
                            )}
                          </div>
                        </div>

                        {/* 严格同曲目的其他版本（流媒体先行 / 他盘收录） */}
                        {tr.relatedVersions.length > 0 && (
                          <div className="ml-9 rounded-md border border-violet-200/70 dark:border-violet-900/60 bg-violet-50/40 dark:bg-violet-950/20 px-3 py-2 space-y-1">
                            <div className="text-[11px] font-medium text-violet-700 dark:text-violet-300 flex items-center gap-1">
                              <Radio className="h-3 w-3" />
                              站内关联同曲目版本（{tr.relatedVersions.length}）
                            </div>
                            {tr.relatedVersions.map((rv) => (
                              <div
                                key={rv.id}
                                className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground"
                              >
                                <span className="truncate">
                                  <Badge variant="outline" className="mr-1.5 text-[10px] font-normal">
                                    {rv.relationType === "streaming_single" ? "流媒体/单曲" : "他盘收录"}
                                  </Badge>
                                  <span className="text-foreground">{rv.albumName}</span>
                                  {" — "}
                                  {rv.title}
                                </span>
                                <span className="font-mono text-[11px] uppercase shrink-0">
                                  {rv.suffix}
                                  {rv.bitRate ? ` ${rv.bitRate}k` : ""}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <ReleaseUploadModal
        target={uploadTarget}
        onClose={() => setUploadTarget(null)}
        onUploadComplete={() => loadDetail()}
      />
    </div>
  )
}
