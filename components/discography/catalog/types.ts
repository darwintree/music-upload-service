import type { MouseEvent, ReactNode } from "react"
import type { BrandKey, OfficialReleaseDetail, OfficialReleaseSummary, OfficialRecentUpdateItem, OfficialTrack } from "@/lib/discography/catalog-core"

export interface NavigationAdapter {
  getPersonHref?: (name: string) => string
  getReleaseHref(slug: string): string
  onNavigate?: (href: string, event: MouseEvent) => void
  getSearchParam?: (key: string) => string | null
  replaceQuery?: (updates: Record<string, string | null>) => void
}

export interface CoverSprite {
  url: string
  cols: number
  rows: number
  col: number
  row: number
}

export type CoverUrlResolver = (release: { slug: string; coverImageUrl: string }) => string | CoverSprite | null

export interface DiscographyViewExtensions<TRelease extends OfficialReleaseSummary = OfficialReleaseSummary> {
  renderHeaderBanner?: () => ReactNode
  renderBrandStats?: (brand: BrandKey) => ReactNode
  renderFilterExtras?: () => ReactNode
  getTileRingClass?: (release: TRelease) => string
  getTileImageClass?: (release: TRelease) => string
  renderTileOverlay?: (release: TRelease) => ReactNode
  renderTileHoverActions?: (release: TRelease) => ReactNode
  renderHoverBarExtras?: (release: TRelease) => ReactNode
  renderListRowBadges?: (release: TRelease) => ReactNode
  renderListRowExtras?: (release: TRelease) => ReactNode
  renderListRowActions?: (release: TRelease) => ReactNode
}

export interface ReleaseDetailExtensions<TDetail extends OfficialReleaseDetail = OfficialReleaseDetail, TTrack extends OfficialTrack = OfficialTrack> {
  renderHeaderBadges?: (detail: TDetail) => ReactNode
  renderHeaderActions?: (detail: TDetail) => ReactNode
  renderExtraSections?: (detail: TDetail) => ReactNode
  renderTrackStatus?: (track: TTrack, detail: TDetail) => ReactNode
  renderTrackExtras?: (track: TTrack, detail: TDetail) => ReactNode
  renderTrackActions?: (track: TTrack, detail: TDetail) => ReactNode
  editCsvUrlBuilder?: (detail: TDetail) => string | null
}

export interface RecentUpdatesExtensions<TItem extends OfficialRecentUpdateItem = OfficialRecentUpdateItem> {
  renderItemBadges?: (item: TItem) => ReactNode
  renderItemActions?: (item: TItem) => ReactNode
}
