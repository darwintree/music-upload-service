"use client"

import type React from "react"

import { useState, useCallback, useRef } from "react"
import { Button } from "@/components/ui/button"
import { Progress } from "@/components/ui/progress"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Upload, X, FileAudio, AlertCircle, CheckCircle, Loader2 } from "lucide-react"
import { useAuth } from "@/hooks/use-auth"
import { useFFmpegTranscode, type TranscodeMetadata } from "@/hooks/use-ffmpeg-transcode"

type TranscodeMode = "aac256" | "none"

interface UploadFile {
  id: string
  file: File
  transcodeMode: TranscodeMode
  progress: number
  status: "pending" | "transcoding" | "uploading" | "success" | "error"
  error?: string
  transcodingProgress?: number
  targetFolder: string
}

interface FileUploadZoneProps {
  onUploadComplete?: (files: UploadFile[]) => void
  selectedFolder?: string
  releaseSlug?: string
  officialMetadata?: TranscodeMetadata
}

interface FileSystemEntry {
  isFile: boolean
  isDirectory: boolean
  name: string
  fullPath: string
}

interface FileSystemFileEntry extends FileSystemEntry {
  file: (success: (file: File) => void, error?: (err: DOMException) => void) => void
}

interface FileSystemDirectoryEntry extends FileSystemEntry {
  createReader: () => FileSystemDirectoryReader
}

interface FileSystemDirectoryReader {
  readEntries: (success: (entries: FileSystemEntry[]) => void, error?: (err: DOMException) => void) => void
}

interface DroppedFile {
  file: File
  relativeDir: string
}

const getRelativeDir = (fullPath: string) => {
  const normalized = fullPath.replace(/\\/g, "/")
  const parts = normalized.split("/").filter(Boolean)
  if (parts.length <= 1) {
    return ""
  }
  return parts.slice(0, -1).join("/")
}

const joinFolderPaths = (base: string, relativeDir: string) => {
  const normalizedBase = base.endsWith("/") ? base.slice(0, -1) : base
  const normalizedRelative = relativeDir.replace(/^\/+|\/+$/g, "")
  if (!normalizedRelative) {
    return normalizedBase
  }
  return `${normalizedBase}/${normalizedRelative}`
}

const readAllDirectoryEntries = (reader: FileSystemDirectoryReader): Promise<FileSystemEntry[]> => {
  const entries: FileSystemEntry[] = []
  return new Promise((resolve, reject) => {
    const readBatch = () => {
      reader.readEntries(
        (batch) => {
          if (batch.length === 0) {
            resolve(entries)
            return
          }
          entries.push(...batch)
          readBatch()
        },
        (err) => reject(err),
      )
    }
    readBatch()
  })
}

const traverseFileTree = async (entry: FileSystemEntry, files: DroppedFile[]) => {
  if (entry.isFile) {
    await new Promise<void>((resolve, reject) => {
      ;(entry as FileSystemFileEntry).file(
        (file) => {
          files.push({ file, relativeDir: getRelativeDir(entry.fullPath) })
          resolve()
        },
        (err) => reject(err),
      )
    })
    return
  }

  if (entry.isDirectory) {
    const reader = (entry as FileSystemDirectoryEntry).createReader()
    const entries = await readAllDirectoryEntries(reader)
    for (const child of entries) {
      await traverseFileTree(child, files)
    }
  }
}

const getFilesFromDragEvent = async (dataTransfer: DataTransfer): Promise<DroppedFile[]> => {
  const items = dataTransfer.items
  if (!items || items.length === 0) {
    return Array.from(dataTransfer.files).map((file) => ({ file, relativeDir: "" }))
  }

  const files: DroppedFile[] = []
  const promises: Promise<void>[] = []

  for (const item of Array.from(items)) {
    if (item.kind !== "file") {
      continue
    }

    // Prefer directory traversal when available (non-standard but supported in Chromium/WebKit).
    const entry = (item as DataTransferItem & { webkitGetAsEntry?: () => FileSystemEntry | null }).webkitGetAsEntry?.()
    if (entry) {
      promises.push(traverseFileTree(entry, files))
      continue
    }

    const file = item.getAsFile()
    if (file) {
      files.push({ file, relativeDir: "" })
    }
  }

  await Promise.all(promises)

  if (files.length === 0) {
    return Array.from(dataTransfer.files).map((file) => ({ file, relativeDir: "" }))
  }

  return files
}

export function FileUploadZone({
  onUploadComplete,
  selectedFolder,
  releaseSlug,
  officialMetadata,
}: FileUploadZoneProps) {
  const [uploadFiles, setUploadFiles] = useState<UploadFile[]>([])
  const [isDragOver, setIsDragOver] = useState(false)
  const [error, setError] = useState("")
  const [transcodeMode, setTranscodeMode] = useState<TranscodeMode>("aac256")
  const [applyOfficialMetadata, setApplyOfficialMetadata] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const { getAuthHeaders } = useAuth()
  const { transcodeToAac, isLosslessFile, loadFFmpeg, isLoading, isLoaded } = useFFmpegTranscode()
  const maxFileSizeMbRaw = Number.parseInt(process.env.NEXT_PUBLIC_MAX_FILE_SIZE_MB ?? "100", 10)
  const maxFileSizeMb = Number.isFinite(maxFileSizeMbRaw) && maxFileSizeMbRaw > 0 ? maxFileSizeMbRaw : 100
  const maxFileSizeBytes = maxFileSizeMb * 1024 * 1024

  const isM4aFile = (file: File): boolean => file.name.toLowerCase().endsWith(".m4a")
  const isMp3File = (file: File): boolean => file.name.toLowerCase().endsWith(".mp3")

  const validateFile = (file: File): string | null => {
    // 检查文件格式
    const isM4a = isM4aFile(file)
    const isMp3 = isMp3File(file)
    const isLossless = isLosslessFile(file)
    
    if (!isM4a && !isMp3 && !isLossless) {
      return "只支持 .m4a、.mp3 和无损音频格式文件 (FLAC, WAV, AIFF, etc.)"
    }

    if (transcodeMode === "none" && isLossless) {
      return "不转码模式只支持直接上传 .m4a 和 .mp3"
    }

    // 检查文件大小
    if (file.size > maxFileSizeBytes) {
      return `文件大小不能超过 ${maxFileSizeMb}MB`
    }

    return null
  }

  const shouldTranscodeFile = useCallback((file: File): boolean => {
    const isSupportedAudioFile = isM4aFile(file) || isMp3File(file) || isLosslessFile(file)
    return transcodeMode === "aac256" && isSupportedAudioFile
  }, [transcodeMode, isLosslessFile])

  const shouldTranscodeUploadFile = useCallback((uploadFile: UploadFile): boolean => {
    const file = uploadFile.file
    const isSupportedAudioFile = isM4aFile(file) || isMp3File(file) || isLosslessFile(file)
    return uploadFile.transcodeMode === "aac256" && isSupportedAudioFile
  }, [isLosslessFile])

  const handleFiles = useCallback(
    (files: DroppedFile[]) => {
      if (!selectedFolder) {
        setError("请先选择目标文件夹")
        return
      }

      const newFiles: UploadFile[] = []
      const errors: string[] = []
      const hasTranscodeFilesInBatch = files.some(item => shouldTranscodeFile(item.file))

      files.forEach((item) => {
        const validationError = validateFile(item.file)
        if (validationError) {
          errors.push(`${item.file.name}: ${validationError}`)
        } else {
          const fileId = Math.random().toString(36).substr(2, 9)
          const targetFolder = joinFolderPaths(selectedFolder, item.relativeDir)
          newFiles.push({
            id: fileId,
            file: item.file,
            transcodeMode,
            progress: 0,
            status: "pending",
            targetFolder,
          })
        }
      })

      if (errors.length > 0) {
        setError(errors.join("; "))
      } else {
        setError("")
      }

      if (newFiles.length > 0) {
        setUploadFiles((prev) => [...prev, ...newFiles])
        
        // Auto-load FFmpeg if there are files that need transcoding.
        if (hasTranscodeFilesInBatch && !isLoaded && !isLoading) {
          loadFFmpeg().catch((error) => {
            console.error("Auto-load FFmpeg failed:", error)
            setError("自动加载转码库失败，请手动点击加载转码库按钮")
          })
        }
      }
    },
    [selectedFolder, shouldTranscodeFile, transcodeMode, isLoaded, isLoading, loadFFmpeg],
  )

  const uploadFile = async (uploadFile: UploadFile) => {
    let fileToUpload = uploadFile.file

    // Transcode if needed.
    if (shouldTranscodeUploadFile(uploadFile)) {
      try {
        setUploadFiles((prev) => prev.map((f) => (f.id === uploadFile.id ? { ...f, status: "transcoding", transcodingProgress: 0 } : f)))

        const result = await transcodeToAac(uploadFile.file, {
          metadata: applyOfficialMetadata && officialMetadata ? officialMetadata : undefined,
          onProgress: (progress, _time) => {
            setUploadFiles((prev) => prev.map((f) => 
              f.id === uploadFile.id ? { ...f, transcodingProgress: progress } : f
            ))
          },
          onError: (error) => {
            setError(error)
          }
        })

        if (result.success && result.outputFile) {
          fileToUpload = result.outputFile
          setUploadFiles((prev) => prev.map((f) => (f.id === uploadFile.id ? { ...f, transcodingProgress: 100 } : f)))
        } else {
          setUploadFiles((prev) =>
            prev.map((f) =>
              f.id === uploadFile.id
                ? {
                    ...f,
                    status: "error",
                    error: result.error || "转码失败",
                  }
                : f,
            ),
          )
          return
        }
      } catch (error) {
        setUploadFiles((prev) =>
          prev.map((f) =>
            f.id === uploadFile.id
              ? {
                  ...f,
                  status: "error",
                  error: "转码失败",
                }
              : f,
          ),
        )
        return
      }
    }

    const formData = new FormData()
    formData.append("file", fileToUpload)
    formData.append("folder", uploadFile.targetFolder)
    if (releaseSlug) {
      formData.append("releaseSlug", releaseSlug)
    }

    try {
      setUploadFiles((prev) => prev.map((f) => (f.id === uploadFile.id ? { ...f, status: "uploading" } : f)))

      const xhr = new XMLHttpRequest()

      return new Promise<void>((resolve, reject) => {
        xhr.upload.addEventListener("progress", (e) => {
          if (e.lengthComputable) {
            const progress = Math.round((e.loaded / e.total) * 100)
            setUploadFiles((prev) => prev.map((f) => (f.id === uploadFile.id ? { ...f, progress } : f)))
          }
        })

        xhr.addEventListener("load", () => {
          if (xhr.status === 200) {
            setUploadFiles((prev) =>
              prev.map((f) => (f.id === uploadFile.id ? { ...f, status: "success", progress: 100 } : f)),
            )
            resolve()
          } else {
            setUploadFiles((prev) =>
              prev.map((f) =>
                f.id === uploadFile.id
                  ? {
                      ...f,
                      status: "error",
                      error: "上传失败",
                    }
                  : f,
              ),
            )
            reject(new Error("Upload failed"))
          }
        })

        xhr.addEventListener("error", () => {
          setUploadFiles((prev) =>
            prev.map((f) =>
              f.id === uploadFile.id
                ? {
                    ...f,
                    status: "error",
                    error: "网络错误",
                  }
                : f,
            ),
          )
          reject(new Error("Network error"))
        })

        xhr.open("POST", "/api/files/upload")
        const headers = getAuthHeaders()
        Object.entries(headers).forEach(([key, value]) => {
          xhr.setRequestHeader(key, value)
        })
        xhr.send(formData)
      })
    } catch (err) {
      setUploadFiles((prev) =>
        prev.map((f) =>
          f.id === uploadFile.id
            ? {
                ...f,
                status: "error",
                error: "上传失败",
              }
            : f,
        ),
      )
    }
  }

  const startUpload = async () => {
    const pendingFiles = uploadFiles.filter((f) => f.status === "pending")
    
    // Check if FFmpeg needs to be loaded for files requiring transcode
    const hasPendingTranscodeFiles = pendingFiles.some(file => shouldTranscodeUploadFile(file))
    if (hasPendingTranscodeFiles && !isLoaded) {
      setError("请先加载转码库")
      return
    }

    for (const file of pendingFiles) {
      await uploadFile(file)
    }

    if (onUploadComplete) {
      onUploadComplete(uploadFiles)
    }
  }

  const removeFile = (id: string) => {
    setUploadFiles((prev) => prev.filter((f) => f.id !== id))
  }

  const clearCompleted = () => {
    setUploadFiles((prev) => prev.filter((f) => f.status === "pending" || f.status === "uploading"))
  }

  const hasTranscodeFiles = uploadFiles.some(file => shouldTranscodeUploadFile(file) && file.status === "pending")
  const needsFFmpeg = hasTranscodeFiles && !isLoaded && !isLoading
  const isAutoLoading = hasTranscodeFiles && !isLoaded && isLoading

  const handleLoadFFmpeg = async () => {
    try {
      await loadFFmpeg()
    } catch (error) {
      setError("加载转码库失败")
    }
  }

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault()
    setIsDragOver(true)
  }, [])

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault()
    setIsDragOver(false)
  }, [])

  const handleDrop = useCallback(
    async (e: React.DragEvent) => {
      e.preventDefault()
      setIsDragOver(false)

      const files = await getFilesFromDragEvent(e.dataTransfer)
      if (files.length > 0) {
        handleFiles(files)
      }
    },
    [handleFiles],
  )

  const handleFileSelect = () => {
    fileInputRef.current?.click()
  }

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files
    if (files) {
      const mappedFiles = Array.from(files).map((file) => {
        const relativePath = (file as File & { webkitRelativePath?: string }).webkitRelativePath || ""
        const relativeDir = relativePath ? getRelativeDir(relativePath) : ""
        return { file, relativeDir }
      })
      handleFiles(mappedFiles)
    }
  }

  const getStatusIcon = (status: UploadFile["status"]) => {
    switch (status) {
      case "success":
        return <CheckCircle className="h-4 w-4 text-green-500" />
      case "error":
        return <AlertCircle className="h-4 w-4 text-destructive" />
      case "uploading":
        return <div className="h-4 w-4 border-2 border-primary border-t-transparent rounded-full animate-spin" />
      case "transcoding":
        return <Loader2 className="h-4 w-4 text-blue-500 animate-spin" />
      default:
        return <FileAudio className="h-4 w-4 text-muted-foreground" />
    }
  }

  const formatFileSize = (bytes: number) => {
    if (bytes === 0) return "0 Bytes"
    const k = 1024
    const sizes = ["Bytes", "KB", "MB", "GB"]
    const i = Math.floor(Math.log(bytes) / Math.log(k))
    return Number.parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + " " + sizes[i]
  }

  return (
    <div className="space-y-4">
      {/* 拖拽上传区域 */}
      <div
        className={`border-2 border-dashed rounded-lg p-8 text-center transition-colors ${
          isDragOver ? "border-primary bg-primary/5" : "border-border hover:border-primary/50"
        }`}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        <Upload className="h-12 w-12 text-muted-foreground mx-auto mb-4" />
        <p className="text-lg font-medium text-foreground mb-2">拖拽音频文件或文件夹到此处上传</p>
        <p className="text-sm text-muted-foreground mb-4">支持 .m4a、.mp3 和无损音频格式 (FLAC, WAV, AIFF等)，单个文件最大 {maxFileSizeMb}MB；可转码为 AAC(256k) 或直接上传 .m4a/.mp3</p>
        {!selectedFolder && (
          <p className="text-sm text-destructive mb-4">请先选择目标文件夹后再上传</p>
        )}
        <div className="flex items-center justify-center gap-1 mb-4">
          <Button
            type="button"
            variant={transcodeMode === "aac256" ? "default" : "outline"}
            size="sm"
            onClick={() => setTranscodeMode("aac256")}
          >
            256k AAC
          </Button>
          <Button
            type="button"
            variant={transcodeMode === "none" ? "default" : "outline"}
            size="sm"
            onClick={() => setTranscodeMode("none")}
          >
            不转码
          </Button>
        </div>
        {officialMetadata && transcodeMode === "aac256" && (
          <label className="inline-flex items-center gap-2 text-xs text-muted-foreground mb-4 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={applyOfficialMetadata}
              onChange={(e) => setApplyOfficialMetadata(e.target.checked)}
              className="rounded border-input"
            />
            <span>
              转码时写入官方元数据
              {officialMetadata.album ? `（专辑：${officialMetadata.album.slice(0, 32)}${officialMetadata.album.length > 32 ? "…" : ""}）` : ""}
            </span>
          </label>
        )}
        <Button onClick={handleFileSelect} className="gap-2">
          <Upload className="h-4 w-4" />
          选择文件
        </Button>
        <input
          ref={fileInputRef}
          type="file"
          accept=".m4a,.mp3,.flac,.wav,.aiff,.aif,.wv,.ape,.tta,.dsf,.dff"
          multiple
          className="hidden"
          onChange={handleFileInputChange}
        />
      </div>

      {/* 错误提示 */}
      {error && (
        <Alert variant="destructive">
          <AlertCircle className="h-4 w-4" />
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {/* 文件列表 */}
      {uploadFiles.length > 0 && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-4">
              <h3 className="text-lg font-medium">上传文件 ({uploadFiles.length})</h3>
              {isAutoLoading && (
                <div className="flex items-center gap-1 text-sm text-blue-600">
                  <Loader2 className="h-3 w-3 animate-spin" />
                  <span>正在准备转码库...</span>
                </div>
              )}
            </div>
            <div className="flex gap-2">
              {(needsFFmpeg || isAutoLoading) && (
                <Button 
                  onClick={handleLoadFFmpeg} 
                  variant="outline" 
                  size="sm" 
                  className="gap-2"
                  disabled={isAutoLoading}
                >
                  <Loader2 className={`h-4 w-4 ${isAutoLoading ? 'animate-spin' : ''}`} />
                  {isAutoLoading ? "加载转码库中..." : "加载转码库"}
                </Button>
              )}
              {uploadFiles.some((f) => f.status === "pending") && (
                <Button 
                  onClick={startUpload} 
                  size="sm" 
                  className="gap-2"
                  disabled={needsFFmpeg || isLoading || isAutoLoading}
                >
                  <Upload className="h-4 w-4" />
                  开始上传
                </Button>
              )}
              {uploadFiles.some((f) => f.status === "success" || f.status === "error") && (
                <Button onClick={clearCompleted} variant="outline" size="sm">
                  清除已完成
                </Button>
              )}
            </div>
          </div>

          <div className="space-y-2">
            {uploadFiles.map((uploadFile) => (
              <div key={uploadFile.id} className="flex items-center gap-3 p-3 border rounded-lg">
                {getStatusIcon(uploadFile.status)}

                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium truncate">
                    {uploadFile.status === "transcoding" && shouldTranscodeUploadFile(uploadFile)
                      ? `${uploadFile.file.name} (转码中...)` 
                      : uploadFile.file.name}
                  </p>
                  <p className="text-xs text-muted-foreground">{formatFileSize(uploadFile.file.size)}</p>
                  <p className="text-xs text-muted-foreground">目标文件夹: {uploadFile.targetFolder}</p>

                  {uploadFile.status === "uploading" && <Progress value={uploadFile.progress} className="mt-2 h-1" />}
                  {uploadFile.status === "transcoding" && (
                    <div className="mt-2">
                      <Progress value={uploadFile.transcodingProgress || 0} className="h-1" />
                      <p className="text-xs text-blue-600 mt-1">转码进度: {uploadFile.transcodingProgress || 0}%</p>
                    </div>
                  )}

                  {uploadFile.error && <p className="text-xs text-destructive mt-1">{uploadFile.error}</p>}
                </div>

                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => removeFile(uploadFile.id)}
                  disabled={uploadFile.status === "uploading" || uploadFile.status === "transcoding"}
                >
                  <X className="h-4 w-4" />
                </Button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
