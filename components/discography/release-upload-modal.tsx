"use client"

import { useState, useEffect } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { FileUploadZone } from "@/components/upload/file-upload-zone"
import { TokenUnlockForm } from "@/components/auth/token-unlock-form"
import { cleanOfficialAlbumTitleForTag } from "@/lib/discography/normalize"
import { useAuth } from "@/hooks/use-auth"
import type { TranscodeMetadata } from "@/hooks/use-ffmpeg-transcode"
import { X, Lock, Folder, Upload } from "lucide-react"

export interface UploadModalTarget {
  releaseSlug: string
  title: string
  releaseDate?: string
  catalogNumber?: string
  recommendedFolder: string
  trackMeta?: {
    disc?: number
    number?: number | null
    title?: string
  }
}

interface ReleaseUploadModalProps {
  target: UploadModalTarget | null
  onClose: () => void
  onUploadComplete?: () => void
}

export function ReleaseUploadModal({ target, onClose, onUploadComplete }: ReleaseUploadModalProps) {
  const { isAuthenticated, login } = useAuth()
  const [folder, setFolder] = useState("")

  useEffect(() => {
    if (target) {
      setFolder(target.recommendedFolder)
    }
  }, [target])

  if (!target) return null

  const officialMetadata: TranscodeMetadata = {
    album: cleanOfficialAlbumTitleForTag(target.title),
    date: target.releaseDate || undefined,
    catalogNumber: target.catalogNumber || undefined,
    title: target.trackMeta?.title || undefined,
    track: target.trackMeta?.number != null ? String(target.trackMeta.number) : undefined,
    disc: target.trackMeta?.disc != null ? String(target.trackMeta.disc) : undefined,
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="bg-card text-card-foreground border rounded-xl shadow-xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden">
        <div className="flex items-start justify-between gap-4 border-b px-6 py-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-base font-semibold">
              <Upload className="h-4 w-4 text-primary shrink-0" />
              <span className="truncate">
                {target.trackMeta?.title ? `补传曲目：${target.trackMeta.title}` : "一键上传补全专辑"}
              </span>
            </div>
            <p className="text-xs text-muted-foreground mt-1 truncate">{target.title}</p>
          </div>
          <Button variant="ghost" size="sm" onClick={onClose} aria-label="关闭">
            <X className="h-4 w-4" />
          </Button>
        </div>

        <div className="overflow-y-auto p-6 space-y-5">
          {!isAuthenticated ? (
            <div className="space-y-4">
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <Lock className="h-4 w-4 text-primary" />
                <span>浏览与查缺无需登录；上传音频文件需先验证上传令牌（与原上传站一致）。</span>
              </div>
              <TokenUnlockForm
                inputId="upload-unlock-token"
                label="上传认证令牌"
                placeholder="输入 AUTH_TOKEN"
                submitLabel="解锁上传"
                onSuccess={(token) => login(token)}
                onCancel={onClose}
              />
            </div>
          ) : (
            <>
              <div className="space-y-2">
                <Label htmlFor="target-upload-folder" className="flex items-center gap-1.5 text-sm">
                  <Folder className="h-4 w-4 text-muted-foreground" />
                  上传目标目录（位于 uploads 根目录下，可按需微调）
                </Label>
                <Input
                  id="target-upload-folder"
                  value={folder}
                  onChange={(e) => setFolder(e.target.value)}
                  placeholder="/gakuen/专辑名"
                />
                <p className="text-xs text-muted-foreground">
                  上传完成后会自动登记该发行物为「已上传待同步」，待 Navidrome 自动扫描后即转为正式收录。
                </p>
              </div>

              <FileUploadZone
                selectedFolder={folder}
                releaseSlug={target.releaseSlug}
                officialMetadata={officialMetadata}
                onUploadComplete={() => {
                  onUploadComplete?.()
                }}
              />
            </>
          )}
        </div>
      </div>
    </div>
  )
}
