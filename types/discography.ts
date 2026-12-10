export type BrandKey =
  | "765pro"
  | "dearly_stars"
  | "cinderella_girls"
  | "million_live"
  | "sidem"
  | "shiny_colors"
  | "gakuen"
  | "va_liv"
  | "cross_brand"

export type MediaType = "CD" | "Digital" | "Blu-ray" | "DVD" | "Other"

export type ReleaseCoverageStatus =
  | "complete"
  | "partial"
  | "uploaded"
  | "missing_with_alt"
  | "missing"
  | "upcoming"

export type MatchMethod =
  | "binding"
  | "catalog"
  | "exact_title"
  | "exact_core"
  | "fuzzy"
  | "none"

export interface MatchedLocalTrack {
  id: string
  albumId: string
  albumName: string
  title: string
  artist: string
  discNumber: number
  trackNumber: number
  suffix: string
  bitRate: number
  duration: number
  path: string
}

export interface RelatedLocalVersion {
  id: string
  albumId: string
  albumName: string
  title: string
  artist: string
  suffix: string
  bitRate: number
  path: string
  relationType: "streaming_single" | "other_album"
}

export interface OfficialTrackView {
  id: number
  disc: number
  number: number | null
  title: string
  artists: string[]
  lyricists: string[]
  composers: string[]
  arrangers: string[]
  isOffVocal: boolean
  isDrama: boolean
  isOptional: boolean
  status: "present" | "uploaded" | "missing_with_alt" | "missing"
  matchedTrack: MatchedLocalTrack | null
  relatedVersions: RelatedLocalVersion[]
}

export interface MatchedLocalAlbum {
  id: string
  name: string
  albumArtist: string
  songCount: number
  year: number
  catalogNum: string
  samplePath: string
  matchMethod: MatchMethod
}

export interface ReleaseBindingInfo {
  releaseId: number
  navidromeAlbumId: string | null
  uploadFolder: string | null
  status: "uploaded" | "manual_bound" | "ignored"
  note: string | null
  updatedAt: string
}

export interface ReleaseSummary {
  slug: string
  canonicalKey: string
  brand: BrandKey
  brandLabel: string
  label: string
  source: string
  url: string
  title: string
  series: string
  mediaType: MediaType
  catalogNumbers: string[]
  releaseDate: string
  coverImageUrl: string
  artists: string[]
  totalTracks: number
  countedTracks: number
  matchedTracks: number
  relatedAltTracks: number
  status: ReleaseCoverageStatus
  matchMethod: MatchMethod
  matchedAlbumName: string | null
  recommendedUploadFolder: string
  contentUpdatedAt: string
  firstSeenAt: string
  hasUploadBinding: boolean
}

export interface ReleaseDetail extends ReleaseSummary {
  alternateUrls: string[]
  priceJpy: number | null
  releaseDateRaw: string
  matchedAlbum: MatchedLocalAlbum | null
  binding: ReleaseBindingInfo | null
  tracks: OfficialTrackView[]
  relatedAlbumsSummary: Array<{
    albumId: string
    albumName: string
    samplePath: string
    matchedTrackCount: number
    relationType: "streaming_single" | "other_album"
  }>
}

export interface BrandStats {
  brand: BrandKey
  label: string
  total: number
  complete: number
  partial: number
  uploaded: number
  missingWithAlt: number
  missing: number
  upcoming: number
  completionRate: number
}

export interface LibrarySummary {
  catalogAvailable: boolean
  navidromeAvailable: boolean
  navidromeAlbumCount: number
  navidromeTrackCount: number
  unmatchedAlbumCount: number
  unmatchedTrackCount: number
  lastCatalogSyncAt: string | null
  navidromeSyncedAt: string | null
  ignoreOptionalTracks: boolean
  includeVideo: boolean
  totals: {
    total: number
    complete: number
    partial: number
    uploaded: number
    missingWithAlt: number
    missing: number
    upcoming: number
    completionRate: number
  }
  brands: BrandStats[]
  availableYears: string[]
}

export interface RecentUpdateItem {
  changeId: number
  releaseSlug: string
  changeType: "added" | "tracks_updated" | "metadata_updated"
  summary: string
  detectedAt: string
  release: ReleaseSummary
}

export interface InventoryCandidateInput {
  album?: string
  folder?: string
  catalogNumber?: string
  tracks?: string[]
}

export interface InventoryMatchResult {
  input: InventoryCandidateInput
  action: "upload_missing_release" | "upload_partial_tracks" | "already_complete" | "no_official_match"
  confidence: "high" | "medium" | "low"
  reason: string
  release?: {
    slug: string
    brand: BrandKey
    title: string
    releaseDate: string
    catalogNumbers: string[]
    status: ReleaseCoverageStatus
    recommendedUploadFolder: string
    missingTrackTitles: string[]
  }
}

export interface UnmatchedLibraryTrack {
  id: string
  title: string
  artist: string
  discNumber: number
  trackNumber: number
  suffix: string
  bitRate: number
  duration: number
  path: string
}

export interface UnmatchedLibraryAlbum {
  id: string
  name: string
  albumArtist: string
  brandHint: string
  songCount: number
  year: number
  catalogNum: string
  folderPath: string
  samplePath: string
  categoryHint: "streaming_single" | "live_or_arrange" | "regular_unmatched"
  tracks?: UnmatchedLibraryTrack[]
}
