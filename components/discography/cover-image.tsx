"use client"

import { useState, useEffect } from "react"
import { Music2 } from "lucide-react"

interface CoverImageProps {
  releaseSlug: string
  hasCover: boolean
  coverUrl?: string
  size?: "thumb" | "full"
  alt: string
  fallbackLabel?: string
  className?: string
  iconClassName?: string
  compactFallback?: boolean
}

function shortHash(input: string): string {
  let h = 2166136261
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return (h >>> 0).toString(36)
}

export function CoverImage({
  releaseSlug,
  hasCover,
  coverUrl,
  size = "thumb",
  alt,
  fallbackLabel,
  className = "w-full h-full object-cover",
  iconClassName = "h-6 w-6 opacity-50",
  compactFallback = false,
}: CoverImageProps) {
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    setFailed(false)
  }, [releaseSlug, hasCover, coverUrl, size])

  if (!hasCover || failed) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center p-1.5 text-center bg-slate-100 dark:bg-slate-800 text-slate-400">
        <Music2 className={`${iconClassName} shrink-0`} />
        {!compactFallback && fallbackLabel && (
          <span className="text-[9px] leading-tight line-clamp-3 font-medium text-slate-500 dark:text-slate-400 mt-1">
            {fallbackLabel}
          </span>
        )}
      </div>
    )
  }

  const params = new URLSearchParams()
  if (size === "thumb") params.set("size", "thumb")
  if (coverUrl) params.set("v", shortHash(coverUrl))
  const query = params.toString()

  return (
    <img
      src={`/api/discography/cover/${encodeURIComponent(releaseSlug)}${query ? `?${query}` : ""}`}
      alt={alt}
      loading="lazy"
      decoding="async"
      onError={() => setFailed(true)}
      className={className}
    />
  )
}
