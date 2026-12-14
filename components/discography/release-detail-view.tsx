"use client"

import { useState, useEffect, useCallback } from "react"
import Link from "next/link"
import { useSearchParams } from "next/navigation"
import { getLastListUrl, replaceUrlQuery } from "@/lib/url-state"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Alert, AlertDescription } from "@/components/ui/alert"
import type { ReleaseDetail, ReleaseDetailResponse, OfficialTrackView } from "@/types/discography"
import { ReleaseDetailView as MetadataDetail } from "imas-music-metadata"
import { CoverageStatusBadge } from "./status-badge"
import { resolveCoverUrl } from "./cover-image"
import { albumUploadTarget } from "./release-adapters"
import { ReleaseUploadModal, type UploadModalTarget } from "./release-upload-modal"
import {
  ArrowLeft,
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

function LibrarySections({ detail }: { detail: ReleaseDetail }) {
  return (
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
  )
}

function TrackExtras({ tr }: { tr: OfficialTrackView }) {
  return (
    <>
      {tr.matchedTrack && (
        <p className="text-xs text-emerald-700 dark:text-emerald-400">
          本盘已收录：{tr.matchedTrack.title} ·{" "}
          <span className="uppercase font-mono">
            {tr.matchedTrack.suffix}
            {tr.matchedTrack.bitRate ? ` ${tr.matchedTrack.bitRate}k` : ""}
          </span>
          <code className="block break-all">{tr.matchedTrack.path}</code>
        </p>
      )}
      {tr.relatedVersions.length > 0 && (
        <div className="mt-2 rounded-md border border-violet-200/70 dark:border-violet-900/60 bg-violet-50/40 dark:bg-violet-950/20 px-3 py-2 space-y-1">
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
    </>
  )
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
      const data: ReleaseDetailResponse = await res.json()
      setDetail({ ...data, tracks: data.tracks.map(track => ({ ...track, id: String(track.id) })) })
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

  const target = albumUploadTarget(detail)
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

      <MetadataDetail<ReleaseDetail, OfficialTrackView>
        detail={detail}
        coverUrlResolver={resolveCoverUrl}
        showOptional={showOptionalTracks}
        onShowOptionalChange={setShowOptionalTracks}
        extensions={{
          renderHeaderBadges: () => (
            <>
              <CoverageStatusBadge status={detail.status} />
              <Badge variant="outline">{MATCH_METHOD_LABELS[detail.matchMethod]}</Badge>
              主曲目 {detail.matchedTracks}/{detail.countedTracks}
            </>
          ),
          renderHeaderActions: () => (
            <>
              <Button onClick={() => setUploadTarget(target)}>
                <Upload />{detail.status === "complete" ? "补充/覆盖上传" : "一键上传本盘"}
              </Button>
              <code className="break-all text-xs">推荐上传目录：{target.recommendedFolder}</code>
            </>
          ),
          renderExtraSections: () => <LibrarySections detail={detail} />,
          renderTrackStatus: tr => (
            <>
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
            </>
          ),
          renderTrackExtras: tr => <TrackExtras tr={tr} />,
          renderTrackActions: tr => tr.status !== "present" && (
            <Button variant="outline" size="sm" onClick={() => setUploadTarget({
              ...target, trackMeta: { disc: tr.disc, number: tr.number, title: tr.title },
            })}>
              <Upload />补传
            </Button>
          ),
        }}
      />
      <ReleaseUploadModal
        target={uploadTarget}
        onClose={() => setUploadTarget(null)}
        onUploadComplete={() => loadDetail()}
      />
    </div>
  )
}
