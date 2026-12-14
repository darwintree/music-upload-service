"use client"

import { useMemo } from "react"
import { useRouter } from "next/navigation"
import type { NavigationAdapter } from "imas-music-metadata"
import type { ReleaseSummary } from "@/types/discography"
import type { UploadModalTarget } from "./release-upload-modal"

export function getReleaseHref(slug: string) {
  return `/discography/${encodeURIComponent(slug)}`
}

export function useReleaseNavigation(): NavigationAdapter {
  const router = useRouter()
  return useMemo(
    () => ({
      getReleaseHref,
      onNavigate(href, event) {
        if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
        event.preventDefault()
        router.push(href)
      },
    }),
    [router],
  )
}

export function albumUploadTarget(release: ReleaseSummary): UploadModalTarget {
  return {
    releaseSlug: release.slug,
    title: release.title,
    releaseDate: release.releaseDate,
    catalogNumber: release.catalogNumbers[0],
    recommendedFolder: release.recommendedUploadFolder,
  }
}
