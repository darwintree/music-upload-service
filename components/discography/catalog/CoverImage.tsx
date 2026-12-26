'use client'

import { useState } from "react"
import { Disc3 } from "lucide-react"
import type { CoverUrlResolver } from "./types"

export interface CoverImageProps {
  slug: string
  title: string
  coverUrl: string
  coverUrlResolver?: CoverUrlResolver
  className?: string
}

export function CoverImage({slug, title, coverUrl, coverUrlResolver, className = ""}: CoverImageProps) {
  const resolved = coverUrlResolver ? coverUrlResolver({slug, coverImageUrl: coverUrl}) : coverUrl
  const [failedUrl, setFailedUrl] = useState<string | null>(null)
  if (resolved && typeof resolved !== "string" && resolved.url !== failedUrl) {
    return <div className="relative size-full overflow-hidden">
      <img src={resolved.url} alt={title} loading="lazy" decoding="async" className={"block max-w-none " + className}
        style={{
          width: `${resolved.cols * 100}%`, height: `${resolved.rows * 100}%`,
          transform: `translate(-${(resolved.col / resolved.cols) * 100}%, -${(resolved.row / resolved.rows) * 100}%)`
        }}
        onError={() => setFailedUrl(resolved.url)} />
    </div>
  }
  const src = typeof resolved === "string" && resolved !== failedUrl ? resolved : null
  return src ? (
    <img src={src} alt={title} loading="lazy" decoding="async"
      className={`size-full object-cover ${className}`}
      onError={() => setFailedUrl(src)} />
  ) : (
    <div className="flex size-full flex-col items-center justify-center gap-1 bg-slate-100 p-2 text-center text-slate-500 dark:bg-slate-800 dark:text-slate-300">
      <Disc3 aria-hidden size={22} />
      <span className="line-clamp-3 text-[10px] leading-tight">{title}</span>
    </div>
  )
}
