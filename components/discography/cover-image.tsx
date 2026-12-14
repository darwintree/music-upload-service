"use client"

import { CoverImage as MetadataCover, type CoverUrlResolver } from "imas-music-metadata"

function coverPath(slug: string) {
  return `/api/discography/cover/${encodeURIComponent(slug)}`
}

export const resolveCoverUrl: CoverUrlResolver = ({ slug, coverImageUrl }) =>
  coverImageUrl ? coverPath(slug) : null

interface CoverImageProps {
  releaseSlug: string
  hasCover: boolean
  alt: string
  className?: string
}

export function CoverImage({ releaseSlug, hasCover, alt, className }: CoverImageProps) {
  return <MetadataCover slug={releaseSlug} title={alt} className={className}
    coverUrl={hasCover ? coverPath(releaseSlug) : ""} />
}
