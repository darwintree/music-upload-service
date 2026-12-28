import fs from "fs"
import path from "path"
import type {
  BrandKey,
  BrandStats,
  InventoryCandidateInput,
  InventoryMatchResult,
  LibrarySummary,
  MatchedLocalAlbum,
  MatchedLocalTrack,
  MatchMethod,
  MediaType,
  OfficialTrack,
  OfficialTrackView,
  RecentUpdateResponseItem,
  RelatedLocalVersion,
  ReleaseBindingInfo,
  ReleaseCoverageStatus,
  ReleaseDetailResponse,
  ReleaseSummary,
  SeriesOrderMap,
  UnmatchedLibraryAlbum,
} from "@/types/discography"
import {
  BRAND_META,
  BRAND_ORDER,
  NON_ORIGINAL_AUDIO_RE,
  buildRecommendedUploadFolder,
  classifyUnmatchedAlbum,
  diceSimilarity,
  expandCatalogRange,
  extractCatalogNumbersFromText,
  extractPrimaryCatalogBase,
  extractSeriesVolumeNumbers,
  inferNavidromeBrand,
  isDramaTitle,
  isOffVocalTitle,
  normAlbumCore,
  normText,
  strictSongKey,
  strictSongParts,
} from "./normalize"
import { parseCsv, resolveSeriesName } from "./catalog-core"

let cachedSeriesOrder: SeriesOrderMap | null = null
let cachedSeriesOrderFp = ""

function loadOfficialSeriesOrder(): SeriesOrderMap {
  const csvPath = path.resolve(process.cwd(), "packages/imas-music-metadata/data/series_order.csv")
  const fp = getFileFingerprint(csvPath)
  if (cachedSeriesOrder && cachedSeriesOrderFp === fp) return cachedSeriesOrder
  const map: SeriesOrderMap = {}
  try {
    if (fs.existsSync(csvPath)) {
      const rows = parseCsv(fs.readFileSync(csvPath, "utf8"))
      for (let i = 1; i < rows.length; i++) {
        const [brandRaw, mediaRaw, series] = rows[i]
        if (!brandRaw || !mediaRaw || !series) continue
        const brand = brandRaw as BrandKey
        const media = mediaRaw as MediaType
        const byBrand = (map[brand] ??= {})
        const list = (byBrand[media] ??= [])
        if (!list.includes(series)) list.push(series)
      }
    }
  } catch (err) {
    console.warn("Failed to load official series_order.csv:", err)
  }
  cachedSeriesOrder = map
  cachedSeriesOrderFp = fp
  return map
}
import {
  getCatalogDbPath,
  getFileFingerprint,
  getNavidromeDataVersion,
  getNavidromeDbPath,
  getNavidromeSnapshotPath,
  openSqliteReadOnly,
  openSqliteReadWrite,
} from "./sqlite"

interface RawCatalogRelease {
  id: number
  slug: string
  canonicalKey: string
  brand: BrandKey
  label: string
  source: string
  url: string
  title: string
  series: string
  mediaType: MediaType
  catalogNumbers: string[]
  releaseDate: string
  releaseDateRaw: string
  priceJpy: number | null
  artists: string[]
  coverImageUrl: string
  alternateUrls: string[]
  firstSeenAt: string
  contentUpdatedAt: string
}

interface RawCatalogTrack extends OfficialTrack {
  releaseId: number
  strictKey: string
}

interface RawCatalogChange {
  id: number
  releaseId: number
  changeType: "added" | "tracks_updated" | "metadata_updated"
  summary: string
  detectedAt: string
}

interface RawNavAlbum {
  id: string
  name: string
  albumArtist: string
  songCount: number
  year: number
  date: string
  catalogNum: string
}

interface RawNavTrack {
  id: string
  albumId: string
  path: string
  title: string
  album: string
  artist: string
  discNumber: number
  trackNumber: number
  catalogNum: string
  suffix: string
  bitRate: number
  duration: number
}

interface IndexedNavAlbum {
  album: RawNavAlbum
  tracks: RawNavTrack[]
  brand: BrandKey | "unknown"
  catalogs: string[]
  normTitle: string
  coreTitle: string
  folderNorm: string
  folderCore: string
  volumeNumbers: string[]
  samplePath: string
  isNonOriginal: boolean
  isSingleLike: boolean
  trackKeys: Set<string>
  tracksByStrictKey: Map<string, RawNavTrack[]>
  tracksByPosition: Map<string, RawNavTrack>
}

interface ComputedReleaseRecord {
  raw: RawCatalogRelease
  tracks: RawCatalogTrack[]
  binding: ReleaseBindingInfo | null
  matchedAlbum: MatchedLocalAlbum | null
  matchMethod: MatchMethod
  recommendedUploadFolder: string
  directTrackMap: Map<string, MatchedLocalTrack>
  relatedVersionsMap: Map<string, RelatedLocalVersion[]>
  summaryIgnoreOpt: ReleaseSummary
  summaryAllTracks: ReleaseSummary
  searchNorm: string
  searchCatLower: string
}

interface MatcherIndexSnapshot {
  fingerprint: string
  navStatFp: string
  navContentVersion: string
  todayIso: string
  loadedAt: number
  catalogAvailable: boolean
  navidromeAvailable: boolean
  lastCatalogSyncAt: string | null
  navidromeSyncedAt: string | null
  navAlbumCount: number
  navTrackCount: number
  releases: ComputedReleaseRecord[]
  releaseById: Map<number, ComputedReleaseRecord>
  releaseBySlug: Map<string, ComputedReleaseRecord>
  changes: RawCatalogChange[]
  unmatchedNavAlbums: UnmatchedLibraryAlbum[]
  librarySummaryCache: Map<string, LibrarySummary>
}

interface SnapshotFingerprintInfo {
  fingerprint: string
  navStatFp: string
  navContentVersion: string
}

const FINGERPRINT_CHECK_INTERVAL_MS = 15_000
const MIN_BACKGROUND_REBUILD_INTERVAL_MS = 30_000
const SWR_DEFER_MS = 200
let cachedSnapshot: MatcherIndexSnapshot | null = null
let lastFingerprintCheckedAt = 0
let lastRebuildStartedAt = 0
let backgroundRefreshTimer: ReturnType<typeof setTimeout> | null = null
let backgroundRefreshInFlight = false

export function invalidateMatcherCache(): void {
  if (backgroundRefreshTimer) {
    clearTimeout(backgroundRefreshTimer)
    backgroundRefreshTimer = null
  }
  cachedSnapshot = null
  lastFingerprintCheckedAt = 0
}

function parseJsonStringArray(val: unknown): string[] {
  if (typeof val !== "string" || !val.trim()) return []
  try {
    const parsed = JSON.parse(val)
    return Array.isArray(parsed) ? parsed.map((x) => String(x)) : []
  } catch {
    return []
  }
}

function getTodayIsoDate(): string {
  // Japan Standard Time (UTC+9) aligns with official Japanese release dates
  const now = new Date(Date.now() + 9 * 60 * 60 * 1000)
  return now.toISOString().slice(0, 10)
}

function mapNavAlbumRow(a: Record<string, unknown>): RawNavAlbum {
  return {
    id: String(a.id),
    name: String(a.name || ""),
    albumArtist: String(a.album_artist || ""),
    songCount: Number(a.song_count || 0),
    year: Number(a.min_year || 0),
    date: String(a.date || a.release_date || ""),
    catalogNum: String(a.catalog_num || ""),
  }
}

function mapNavTrackRow(t: Record<string, unknown>): RawNavTrack {
  return {
    id: String(t.id),
    albumId: String(t.album_id),
    path: String(t.path || ""),
    title: String(t.title || ""),
    album: String(t.album || ""),
    artist: String(t.artist || ""),
    discNumber: Number(t.disc_number || 1),
    trackNumber: Number(t.track_number || 0),
    catalogNum: String(t.catalog_num || ""),
    suffix: String(t.suffix || ""),
    bitRate: Number(t.bit_rate || 0),
    duration: Number(t.duration || 0),
  }
}

function loadCatalogData(): {
  available: boolean
  lastSyncAt: string | null
  releases: RawCatalogRelease[]
  tracksByRelease: Map<number, RawCatalogTrack[]>
  changes: RawCatalogChange[]
  bindings: Map<number, ReleaseBindingInfo>
} {
  const dbPath = getCatalogDbPath()
  let db
  try {
    db = openSqliteReadOnly(dbPath)
  } catch (err) {
    console.error("Failed to open catalog SQLite DB:", err)
    db = null
  }
  if (!db) {
    return {
      available: false,
      lastSyncAt: null,
      releases: [],
      tracksByRelease: new Map(),
      changes: [],
      bindings: new Map(),
    }
  }

  try {
    const syncRow = db
      .prepare("SELECT finished_at FROM sync_runs ORDER BY id DESC LIMIT 1")
      .get() as { finished_at?: string } | undefined

    const releaseRows = db
      .prepare(
        `SELECT id, slug, canonical_key, brand, label, source, url, title, series, media_type,
                catalog_numbers, release_date, release_date_raw, price_jpy, artists,
                cover_image_url, alternate_urls, first_seen_at, content_updated_at
         FROM releases
         ORDER BY COALESCE(NULLIF(release_date, ''), '0000-00-00') DESC, id DESC`,
      )
      .all()

    const releases: RawCatalogRelease[] = releaseRows.map((r) => ({
      id: Number(r.id),
      slug: String(r.slug || ""),
      canonicalKey: String(r.canonical_key || ""),
      brand: (String(r.brand || "765pro") as BrandKey) in BRAND_META
        ? (String(r.brand) as BrandKey)
        : "cross_brand",
      label: String(r.label || ""),
      source: String(r.source || ""),
      url: String(r.url || ""),
      title: String(r.title || ""),
      series: String(r.series || ""),
      mediaType: (String(r.media_type || "CD") as MediaType),
      catalogNumbers: parseJsonStringArray(r.catalog_numbers),
      releaseDate: String(r.release_date || ""),
      releaseDateRaw: String(r.release_date_raw || ""),
      priceJpy: r.price_jpy != null ? Number(r.price_jpy) : null,
      artists: parseJsonStringArray(r.artists),
      coverImageUrl: String(r.cover_image_url || ""),
      alternateUrls: parseJsonStringArray(r.alternate_urls),
      firstSeenAt: String(r.first_seen_at || ""),
      contentUpdatedAt: String(r.content_updated_at || ""),
    }))

    const trackRows = db
      .prepare(
        `SELECT id, release_id, disc, track_number, title, artists, lyricists, composers, arrangers
         FROM tracks
         ORDER BY release_id ASC, disc ASC, COALESCE(track_number, 999) ASC, id ASC`,
      )
      .all()

    const tracksByRelease = new Map<number, RawCatalogTrack[]>()
    for (const row of trackRows) {
      const title = String(row.title || "")
      const isOffVocal = isOffVocalTitle(title)
      const isDrama = isDramaTitle(title)
      const tr: RawCatalogTrack = {
        id: String(row.id),
        releaseId: Number(row.release_id),
        disc: Number(row.disc || 1),
        number: row.track_number != null ? Number(row.track_number) : null,
        title,
        artists: parseJsonStringArray(row.artists),
        lyricists: parseJsonStringArray(row.lyricists),
        composers: parseJsonStringArray(row.composers),
        arrangers: parseJsonStringArray(row.arrangers),
        strictKey: strictSongKey(title),
        isOffVocal,
        isDrama,
        isOptional: isOffVocal || isDrama,
      }
      const list = tracksByRelease.get(tr.releaseId)
      if (list) list.push(tr)
      else tracksByRelease.set(tr.releaseId, [tr])
    }

    const changeRows = db
      .prepare(
        `SELECT id, release_id, change_type, summary, detected_at
         FROM release_changes
         ORDER BY detected_at DESC, id DESC
         LIMIT 200`,
      )
      .all()

    const changes: RawCatalogChange[] = changeRows.map((c) => ({
      id: Number(c.id),
      releaseId: Number(c.release_id),
      changeType: String(c.change_type || "metadata_updated") as RawCatalogChange["changeType"],
      summary: String(c.summary || ""),
      detectedAt: String(c.detected_at || ""),
    }))

    const bindings = new Map<number, ReleaseBindingInfo>()
    try {
      const bindingRows = db
        .prepare("SELECT release_id, navidrome_album_id, upload_folder, status, note, updated_at FROM release_bindings")
        .all()
      for (const b of bindingRows) {
        const relId = Number(b.release_id)
        bindings.set(relId, {
          releaseId: relId,
          navidromeAlbumId: b.navidrome_album_id ? String(b.navidrome_album_id) : null,
          uploadFolder: b.upload_folder ? String(b.upload_folder) : null,
          status: String(b.status || "uploaded") as ReleaseBindingInfo["status"],
          note: b.note ? String(b.note) : null,
          updatedAt: String(b.updated_at || ""),
        })
      }
    } catch {
      // table may not exist on legacy db
    }

    return {
      available: true,
      lastSyncAt: syncRow?.finished_at ? String(syncRow.finished_at) : null,
      releases,
      tracksByRelease,
      changes,
      bindings,
    }
  } finally {
    db.close()
  }
}

function loadNavidromeData(): {
  available: boolean
  syncedAt: string | null
  albums: RawNavAlbum[]
  tracks: RawNavTrack[]
} {
  const navDbPath = getNavidromeDbPath()
  let db = null
  try {
    db = openSqliteReadOnly(navDbPath)
  } catch (err) {
    console.error("Failed to open Navidrome SQLite DB:", err)
  }
  if (db) {
    try {
      const albumRows = db
        .prepare(
          `SELECT id, name, album_artist, song_count, min_year, date, release_date, catalog_num
           FROM album
           WHERE missing = 0 OR missing IS NULL`,
        )
        .all()

      const trackRows = db
        .prepare(
          `SELECT id, album_id, path, title, album, artist, disc_number, track_number,
                  catalog_num, suffix, bit_rate, duration
           FROM media_file
           WHERE missing = 0 OR missing IS NULL`,
        )
        .all()

      let syncedAt: string | null = null
      try {
        const st = fs.statSync(navDbPath)
        syncedAt = st.mtime.toISOString()
      } catch {
        // ignore
      }

      return {
        available: true,
        syncedAt,
        albums: albumRows.map(mapNavAlbumRow),
        tracks: trackRows.map(mapNavTrackRow),
      }
    } catch (err) {
      console.error("Failed to query Navidrome SQLite DB:", err)
    } finally {
      db.close()
    }
  }

  // Fallback for local dev: read exported JSON snapshot when NAVIDROME_SNAPSHOT_PATH is configured
  const snapPath = getNavidromeSnapshotPath()
  if (snapPath && fs.existsSync(snapPath)) {
    try {
      const raw = JSON.parse(fs.readFileSync(snapPath, "utf-8")) as {
        albums?: Array<Record<string, unknown>>
        tracks?: Array<Record<string, unknown>>
      }
      const st = fs.statSync(snapPath)
      return {
        available: true,
        syncedAt: st.mtime.toISOString(),
        albums: (raw.albums || []).map(mapNavAlbumRow),
        tracks: (raw.tracks || []).map(mapNavTrackRow),
      }
    } catch (err) {
      console.error("Failed to read Navidrome JSON snapshot:", err)
    }
  }

  return { available: false, syncedAt: null, albums: [], tracks: [] }
}

function isBrandCompatible(officialBrand: BrandKey, localBrand: BrandKey | "unknown"): boolean {
  if (localBrand === "unknown" || localBrand === "cross_brand") return true
  if (officialBrand === localBrand) return true
  if (officialBrand === "dearly_stars" && localBrand === "765pro") return true
  if (officialBrand === "cross_brand") return true
  // Million Live! uploads are sometimes placed under uploads/765/
  if (officialBrand === "million_live" && localBrand === "765pro") return true
  return false
}

function hasConflictingVolumeNumbers(aNums: string[], bNums: string[]): boolean {
  if (aNums.length === 0 || bNums.length === 0) return false
  // If both titles carry numbered volumes (e.g. "15" vs "01"), they must share at least one volume number
  const setB = new Set(bNums)
  return !aNums.some((n) => setB.has(n))
}

function resolveSnapshotFingerprint(
  previous: MatcherIndexSnapshot | null,
  today: string,
): SnapshotFingerprintInfo {
  const catalogFp = getFileFingerprint(getCatalogDbPath())
  const snapshotPath = getNavidromeSnapshotPath()
  const navSnapshotFp = snapshotPath ? getFileFingerprint(snapshotPath) : "none"
  const navDbPath = getNavidromeDbPath()
  const rawNavStatFp = getFileFingerprint(navDbPath)

  let navStatFp = rawNavStatFp
  let navContentVersion: string

  if (previous && previous.navStatFp === rawNavStatFp) {
    // Navidrome DB & WAL untouched since last check; skip SQLite open completely
    navContentVersion = previous.navContentVersion
  } else {
    const probed = getNavidromeDataVersion(navDbPath)
    if (probed !== null) {
      navContentVersion = probed
    } else if (previous) {
      // Transient read/lock error: retain previous version and retry on next check window
      navContentVersion = previous.navContentVersion
      navStatFp = previous.navStatFp
    } else {
      navContentVersion = "unavailable"
      navStatFp = "probe_error"
    }
  }

  return {
    fingerprint: `${today}::${catalogFp}::${navContentVersion}::${navSnapshotFp}`,
    navStatFp,
    navContentVersion,
  }
}

function scheduleBackgroundRefresh(): void {
  if (backgroundRefreshInFlight || backgroundRefreshTimer) return
  const elapsed = Date.now() - lastRebuildStartedAt
  const delayMs =
    elapsed >= MIN_BACKGROUND_REBUILD_INTERVAL_MS
      ? SWR_DEFER_MS
      : Math.max(SWR_DEFER_MS, MIN_BACKGROUND_REBUILD_INTERVAL_MS - elapsed)

  backgroundRefreshTimer = setTimeout(() => {
    backgroundRefreshTimer = null
    if (backgroundRefreshInFlight) return
    backgroundRefreshInFlight = true
    try {
      const today = getTodayIsoDate()
      const fp = resolveSnapshotFingerprint(cachedSnapshot, today)
      if (!cachedSnapshot || cachedSnapshot.fingerprint !== fp.fingerprint) {
        computeSnapshot(today, fp)
      } else {
        cachedSnapshot.navStatFp = fp.navStatFp
      }
      lastFingerprintCheckedAt = Date.now()
    } catch (err) {
      console.error("Background discography snapshot refresh failed:", err)
    } finally {
      backgroundRefreshInFlight = false
    }
  }, delayMs)

  if (typeof backgroundRefreshTimer.unref === "function") {
    backgroundRefreshTimer.unref()
  }
}

function buildSnapshot(): MatcherIndexSnapshot {
  const now = Date.now()
  const today = getTodayIsoDate()

  if (!cachedSnapshot) {
    const fp = resolveSnapshotFingerprint(null, today)
    lastFingerprintCheckedAt = now
    return computeSnapshot(today, fp)
  }

  if (
    cachedSnapshot.todayIso === today &&
    now - lastFingerprintCheckedAt < FINGERPRINT_CHECK_INTERVAL_MS
  ) {
    return cachedSnapshot
  }

  const fp = resolveSnapshotFingerprint(cachedSnapshot, today)
  lastFingerprintCheckedAt = now

  if (cachedSnapshot.fingerprint === fp.fingerprint) {
    cachedSnapshot.navStatFp = fp.navStatFp
    return cachedSnapshot
  }

  // Stale-While-Revalidate: return warm snapshot immediately and refresh in background
  scheduleBackgroundRefresh()
  return cachedSnapshot
}

function computeSnapshot(
  today: string,
  fp: SnapshotFingerprintInfo,
): MatcherIndexSnapshot {
  const now = Date.now()
  lastRebuildStartedAt = now

  const catalog = loadCatalogData()
  const nav = loadNavidromeData()

  // Index Navidrome albums & tracks
  const tracksByAlbum = new Map<string, RawNavTrack[]>()
  for (const t of nav.tracks) {
    const arr = tracksByAlbum.get(t.albumId)
    if (arr) arr.push(t)
    else tracksByAlbum.set(t.albumId, [t])
  }

  const navIndex = new Map<string, IndexedNavAlbum>()
  const navByCat = new Map<string, string[]>()
  const navByNorm = new Map<string, string[]>()
  const navByCore = new Map<string, string[]>()
  const strictTrackGlobal = new Map<string, Array<{ album: IndexedNavAlbum; track: RawNavTrack }>>()

  const pushMap = <K, V>(map: Map<K, V[]>, key: K, val: V) => {
    const list = map.get(key)
    if (list) list.push(val)
    else map.set(key, [val])
  }

  for (const alb of nav.albums) {
    const ts = tracksByAlbum.get(alb.id) || []
    if (ts.length === 0) continue

    const samplePath = ts[0].path
    const brand = inferNavidromeBrand(samplePath)
    const isNonOriginal = NON_ORIGINAL_AUDIO_RE.test(samplePath) || NON_ORIGINAL_AUDIO_RE.test(alb.name)

    const catBlob = [
      alb.catalogNum,
      alb.name,
      ...ts.slice(0, 3).map((t) => t.catalogNum),
      ...ts.slice(0, 2).map((t) => t.path),
    ].join(" ")
    const catalogs = extractCatalogNumbersFromText(catBlob)

    const normTitle = normText(alb.name)
    const coreTitle = normAlbumCore(alb.name)
    const pathParts = samplePath.split("/")
    const folderRaw = pathParts.length >= 2 ? pathParts[pathParts.length - 2] : ""
    const folderClean = folderRaw.replace(/^\[[\d.\-\s]+\]\s*/, "")
    const folderNorm = normText(folderClean)
    const folderCore = normAlbumCore(folderClean)

    const trackKeys = new Set<string>()
    const tracksByStrictKey = new Map<string, RawNavTrack[]>()
    const tracksByPosition = new Map<string, RawNavTrack>()

    const streamingMarkers = (process.env.STREAMING_PATH_MARKERS || "")
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
    const lowerSamplePath = samplePath.toLowerCase()
    const isSingleLike =
      ts.length <= 2 ||
      streamingMarkers.some((m) => lowerSamplePath.includes(m)) ||
      (samplePath.startsWith("uploads/") && ts.length === 1)

    const indexed: IndexedNavAlbum = {
      album: alb,
      tracks: ts,
      brand,
      catalogs,
      normTitle,
      coreTitle,
      folderNorm,
      folderCore,
      volumeNumbers: extractSeriesVolumeNumbers(alb.name),
      samplePath,
      isNonOriginal,
      isSingleLike,
      trackKeys,
      tracksByStrictKey,
      tracksByPosition,
    }

    for (const t of ts) {
      const sk = strictSongKey(t.title)
      if (sk) {
        trackKeys.add(sk)
        pushMap(tracksByStrictKey, sk, t)
        if (!isNonOriginal) {
          pushMap(strictTrackGlobal, sk, { album: indexed, track: t })
        }
      }
      const posKey = `${t.discNumber || 1}:${t.trackNumber || 0}`
      if (!tracksByPosition.has(posKey)) {
        tracksByPosition.set(posKey, t)
      }
    }

    navIndex.set(alb.id, indexed)
    const indexedCatKeys = new Set<string>()
    for (const c of catalogs) {
      for (const exp of expandCatalogRange(c)) indexedCatKeys.add(exp)
    }
    if (alb.catalogNum) {
      for (const exp of expandCatalogRange(alb.catalogNum)) indexedCatKeys.add(exp)
    }
    for (const c of indexedCatKeys) pushMap(navByCat, c, alb.id)
    if (normTitle) pushMap(navByNorm, normTitle, alb.id)
    if (coreTitle) pushMap(navByCore, coreTitle, alb.id)
    if (folderNorm && folderNorm !== normTitle) pushMap(navByNorm, folderNorm, alb.id)
    if (folderCore && folderCore !== coreTitle) pushMap(navByCore, folderCore, alb.id)
  }

  const exposePaths = process.env.EXPOSE_LIBRARY_PATHS !== "false"
  const maskPath = (p: string): string => (exposePaths ? p : "")

  const matchedNavAlbumIds = new Set<string>()
  const computedList: ComputedReleaseRecord[] = []
  const releaseById = new Map<number, ComputedReleaseRecord>()
  const releaseBySlug = new Map<string, ComputedReleaseRecord>()

  for (const r of catalog.releases) {
    const tracks = catalog.tracksByRelease.get(r.id) || []
    const binding = catalog.bindings.get(r.id) || null
    const recommendedUploadFolder = buildRecommendedUploadFolder(r.brand, r.title, r.catalogNumbers)

    const mainTracks = tracks.filter((t) => !t.isOptional && t.strictKey)
    const mainKeys = new Set(mainTracks.map((t) => t.strictKey))
    const rNorm = normText(r.title)
    const rCore = normAlbumCore(r.title)
    const rVolNums = extractSeriesVolumeNumbers(r.title)
    const isFuture = Boolean(r.releaseDate && r.releaseDate > today)

    let matchedAid: string | null = null
    let matchedAids: string[] = []
    let matchMethod: MatchMethod = "none"

    const canBindAlbum = (aid: string, isExact: boolean): boolean => {
      const info = navIndex.get(aid)
      if (!info) return false
      if (!isExact && info.isNonOriginal) return false
      // Guard: do not falsely bind a 1-track streaming single to a multi-track CD
      if (r.mediaType === "CD" && tracks.length >= 2 && info.tracks.length === 1 && !isExact) {
        return false
      }
      return true
    }

    // 1. Explicit manual binding
    if (binding?.navidromeAlbumId && navIndex.has(binding.navidromeAlbumId)) {
      matchedAid = binding.navidromeAlbumId
      matchedAids = [matchedAid]
      matchMethod = "binding"
    }

    // 2. Exact catalog number match (expands multi-CD / multi-disc ranges like COCC-18132~4 and binds all matching local discs)
    if (!matchedAid) {
      const foundSet = new Set<string>()
      for (const cat of r.catalogNumbers) {
        for (const expCat of expandCatalogRange(cat)) {
          const cands = navByCat.get(expCat)
          if (!cands) continue
          for (const aid of cands) {
            if (navIndex.has(aid)) foundSet.add(aid)
          }
        }
      }
      if (foundSet.size > 0) {
        matchedAids = Array.from(foundSet).sort(
          (a, b) => (navIndex.get(b)?.tracks.length || 0) - (navIndex.get(a)?.tracks.length || 0),
        )
        matchedAid = matchedAids[0]
        matchMethod = "catalog"
      }
    }

    // 3. Exact normalized title or core title match
    if (!matchedAid && rNorm && navByNorm.has(rNorm)) {
      const cands = (navByNorm.get(rNorm) || []).filter((aid) => canBindAlbum(aid, true))
      const sameBrand = cands.filter((aid) => isBrandCompatible(r.brand, navIndex.get(aid)!.brand))
      if (sameBrand.length > 0 || cands.length > 0) {
        matchedAid = (sameBrand[0] || cands[0]) ?? null
        matchMethod = "exact_title"
      }
    }

    if (!matchedAid && rCore.length >= 5 && navByCore.has(rCore)) {
      const cands = (navByCore.get(rCore) || []).filter((aid) => canBindAlbum(aid, true))
      const sameBrand = cands.filter((aid) => isBrandCompatible(r.brand, navIndex.get(aid)!.brand))
      if (sameBrand.length > 0 || cands.length > 0) {
        matchedAid = (sameBrand[0] || cands[0]) ?? null
        matchMethod = "exact_core"
      }
    }

    // 4. Strict fuzzy match (never fuzzy-match unreleased 0-track placeholders; require track overlap & volume consistency)
    if (!matchedAid && !(isFuture && mainKeys.size === 0)) {
      let bestAid: string | null = null
      let bestScore = 0

      if (mainKeys.size > 0) {
        // 倒排剪枝：只考察至少重合 1 首主曲目的本地专辑，将每轮候选从 ~1300 降到 2~5 张（数学结果完全等价）
        const overlapByAlbum = new Map<string, number>()
        for (const k of mainKeys) {
          const hits = strictTrackGlobal.get(k)
          if (!hits) continue
          const seenInKey = new Set<string>()
          for (const { album: info } of hits) {
            const aid = info.album.id
            if (seenInKey.has(aid)) continue
            seenInKey.add(aid)
            overlapByAlbum.set(aid, (overlapByAlbum.get(aid) || 0) + 1)
          }
        }

        for (const [aid, ov] of overlapByAlbum.entries()) {
          const info = navIndex.get(aid)
          if (!info) continue
          if (!isBrandCompatible(r.brand, info.brand)) continue
          if (!canBindAlbum(aid, false)) continue
          if (hasConflictingVolumeNumbers(rVolNums, info.volumeNumbers)) continue

          const sim1 = rCore && info.coreTitle ? diceSimilarity(rCore, info.coreTitle) : 0
          const sim2 = rCore && info.folderCore ? diceSimilarity(rCore, info.folderCore) : 0
          const titleSim = Math.max(sim1, sim2)
          const ovRatio = ov / mainKeys.size
          const qualifies =
            (titleSim >= 0.66 && ov >= 1) || (ov >= 2 && ovRatio >= 0.5 && titleSim >= 0.42)
          if (!qualifies) continue
          const score = 0.5 * titleSim + 0.5 * ovRatio
          if (score > bestScore) {
            bestScore = score
            bestAid = aid
          }
        }
      } else if (!isFuture && rCore) {
        // Only match 0-track past releases if title is nearly identical
        for (const [aid, info] of navIndex.entries()) {
          if (!isBrandCompatible(r.brand, info.brand)) continue
          if (!canBindAlbum(aid, false)) continue
          if (hasConflictingVolumeNumbers(rVolNums, info.volumeNumbers)) continue

          const sim1 = info.coreTitle ? diceSimilarity(rCore, info.coreTitle) : 0
          const sim2 = info.folderCore ? diceSimilarity(rCore, info.folderCore) : 0
          const titleSim = Math.max(sim1, sim2)
          if (titleSim >= 0.9 && titleSim > bestScore) {
            bestScore = titleSim
            bestAid = aid
          }
        }
      }

      if (bestAid) {
        matchedAid = bestAid
        matchMethod = "fuzzy"
      }
    }

    let matchedAlbum: MatchedLocalAlbum | null = null
    const directTrackMap = new Map<string, MatchedLocalTrack>()

    if (matchedAid && matchedAids.length === 0) {
      matchedAids = [matchedAid]
    }
    const matchedAidSet = new Set(matchedAids)

    if (matchedAid && navIndex.has(matchedAid)) {
      for (const aid of matchedAids) {
        matchedNavAlbumIds.add(aid)
      }
      const matchedInfos = matchedAids
        .map((aid) => navIndex.get(aid))
        .filter((x): x is IndexedNavAlbum => Boolean(x))
      const info = matchedInfos[0]
      const combinedSongCount = matchedInfos.reduce((sum, x) => sum + x.album.songCount, 0)
      matchedAlbum = {
        id: info.album.id,
        name: info.album.name,
        albumArtist: info.album.albumArtist,
        songCount: combinedSongCount,
        year: info.album.year,
        catalogNum: info.album.catalogNum,
        samplePath: maskPath(info.samplePath),
        matchMethod,
      }

      // Align tracks across all bound local albums (handles multi-disc & multi-CD bundle pages cleanly)
      for (const tr of tracks) {
        let localTrack: RawNavTrack | null = null
        let localOwner: IndexedNavAlbum = info

        if (tr.strictKey) {
          for (const mi of matchedInfos) {
            const hit = mi.tracksByStrictKey.get(tr.strictKey)
            if (hit && hit.length > 0) {
              localTrack = hit[0]
              localOwner = mi
              break
            }
          }
        }
        if (!localTrack && tr.number != null) {
          for (const mi of matchedInfos) {
            const posCand = mi.tracksByPosition.get(`${tr.disc || 1}:${tr.number}`)
            if (posCand) {
              const pParts = strictSongParts(strictSongKey(posCand.title))
              const tParts = strictSongParts(tr.strictKey)
              if (pParts.base && tParts.base && diceSimilarity(pParts.base, tParts.base) >= 0.65) {
                localTrack = posCand
                localOwner = mi
                break
              }
            }
          }
        }
        if (!localTrack && tr.strictKey) {
          const tParts = strictSongParts(tr.strictKey)
          let bestLocal: RawNavTrack | null = null
          let bestOwner: IndexedNavAlbum = info
          let bestSim = 0
          for (const mi of matchedInfos) {
            for (const lt of mi.tracks) {
              const lParts = strictSongParts(strictSongKey(lt.title))
              if (lParts.quals !== tParts.quals) continue
              const sim = diceSimilarity(tParts.base, lParts.base)
              if (sim > bestSim) {
                bestSim = sim
                bestLocal = lt
                bestOwner = mi
              }
            }
          }
          if (bestLocal && bestSim >= 0.78) {
            localTrack = bestLocal
            localOwner = bestOwner
          }
        }

        if (localTrack) {
          directTrackMap.set(tr.id, {
            id: localTrack.id,
            albumId: localTrack.albumId,
            albumName: localOwner.album.name,
            title: localTrack.title,
            artist: localTrack.artist,
            discNumber: localTrack.discNumber,
            trackNumber: localTrack.trackNumber,
            suffix: localTrack.suffix,
            bitRate: localTrack.bitRate,
            duration: localTrack.duration,
            path: maskPath(localTrack.path),
          })
        }
      }
    }

    // Strict same-recording related versions across other albums (e.g. streaming singles / same recording in another album)
    const relatedVersionsMap = new Map<string, RelatedLocalVersion[]>()
    for (const tr of tracks) {
      if (!tr.strictKey) continue
      const candidates = strictTrackGlobal.get(tr.strictKey)
      if (!candidates || candidates.length === 0) continue

      const seenAlbums = new Set<string>()
      const related: RelatedLocalVersion[] = []
      for (const { album: otherAlbum, track: otherTrack } of candidates) {
        if (matchedAidSet.has(otherAlbum.album.id)) continue
        if (!isBrandCompatible(r.brand, otherAlbum.brand)) continue
        if (seenAlbums.has(otherAlbum.album.id)) continue
        seenAlbums.add(otherAlbum.album.id)

        related.push({
          id: otherTrack.id,
          albumId: otherAlbum.album.id,
          albumName: otherAlbum.album.name,
          title: otherTrack.title,
          artist: otherTrack.artist,
          suffix: otherTrack.suffix,
          bitRate: otherTrack.bitRate,
          path: maskPath(otherTrack.path),
          relationType: otherAlbum.isSingleLike ? "streaming_single" : "other_album",
        })
        if (related.length >= 8) break
      }

      if (related.length > 0) {
        relatedVersionsMap.set(tr.id, related)
      }
    }

    const resolvedSeries = resolveSeriesName(r.brand, r.series, r.title, r.mediaType, r.releaseDate)
    const summaryIgnoreOpt = computeReleaseSummary(
      r,
      resolvedSeries,
      tracks,
      binding,
      matchedAlbum,
      matchMethod,
      recommendedUploadFolder,
      directTrackMap,
      relatedVersionsMap,
      today,
      true,
    )
    const summaryAllTracks = computeReleaseSummary(
      r,
      resolvedSeries,
      tracks,
      binding,
      matchedAlbum,
      matchMethod,
      recommendedUploadFolder,
      directTrackMap,
      relatedVersionsMap,
      today,
      false,
    )
    const searchNorm = [
      normText(r.title),
      normText(resolvedSeries),
      normText(r.artists.join(" ")),
      ...tracks.map((t) => normText(t.title)),
    ].join("\n")
    const normalizedUrls = [r.url, ...r.alternateUrls]
      .filter(Boolean)
      .map((u) => u.trim().toLowerCase().replace(/\/+$/, ""))
    const searchCatLower = `${r.slug} ${r.catalogNumbers.join(" ")} ${normalizedUrls.join(" ")}`.toLowerCase()

    const record: ComputedReleaseRecord = {
      raw: r,
      tracks,
      binding,
      matchedAlbum,
      matchMethod,
      recommendedUploadFolder,
      directTrackMap,
      relatedVersionsMap,
      summaryIgnoreOpt,
      summaryAllTracks,
      searchNorm,
      searchCatLower,
    }
    computedList.push(record)
    releaseById.set(r.id, record)
    if (r.slug) {
      releaseBySlug.set(r.slug.toLowerCase(), record)
    }
  }

  // Build unmatched local albums list for UI inspection & Agent curation
  const unmatchedNavAlbums: UnmatchedLibraryAlbum[] = []
  for (const [aid, info] of navIndex.entries()) {
    if (matchedNavAlbumIds.has(aid)) continue
    const lastSlash = info.samplePath.lastIndexOf("/")
    const folderPath = lastSlash > 0 ? info.samplePath.slice(0, lastSlash) : ""
    const sortedTracks = [...info.tracks].sort(
      (a, b) => a.discNumber - b.discNumber || a.trackNumber - b.trackNumber || a.path.localeCompare(b.path),
    )
    unmatchedNavAlbums.push({
      id: aid,
      name: info.album.name,
      albumArtist: info.album.albumArtist,
      brandHint: info.brand,
      songCount: info.tracks.length,
      year: info.album.year,
      catalogNum: info.album.catalogNum || info.catalogs[0] || "",
      folderPath: maskPath(folderPath),
      samplePath: maskPath(info.samplePath),
      categoryHint: classifyUnmatchedAlbum({
        name: info.album.name,
        folderPath,
        isNonOriginal: info.isNonOriginal,
        isSingleLike: info.isSingleLike,
      }),
      tracks: sortedTracks.map((t) => ({
        id: t.id,
        title: t.title,
        artist: t.artist,
        discNumber: t.discNumber,
        trackNumber: t.trackNumber,
        suffix: t.suffix,
        bitRate: t.bitRate,
        duration: t.duration,
        path: maskPath(t.path),
      })),
    })
  }

  unmatchedNavAlbums.sort((a, b) => {
    const order: Record<UnmatchedLibraryAlbum["categoryHint"], number> = {
      regular_unmatched: 0,
      solo_or_venue: 1,
      bd_or_bonus: 2,
      spinoff_radio_ost: 3,
      streaming_single: 4,
      live_or_arrange: 5,
    }
    const catCmp = order[a.categoryHint] - order[b.categoryHint]
    if (catCmp !== 0) return catCmp
    return (b.year || 0) - (a.year || 0) || a.folderPath.localeCompare(b.folderPath)
  })

  cachedSnapshot = {
    fingerprint: fp.fingerprint,
    navStatFp: fp.navStatFp,
    navContentVersion: fp.navContentVersion,
    todayIso: today,
    loadedAt: now,
    catalogAvailable: catalog.available,
    navidromeAvailable: nav.available,
    lastCatalogSyncAt: catalog.lastSyncAt,
    navidromeSyncedAt: nav.syncedAt,
    navAlbumCount: navIndex.size,
    navTrackCount: nav.tracks.length,
    releases: computedList,
    releaseById,
    releaseBySlug,
    changes: catalog.changes,
    unmatchedNavAlbums,
    librarySummaryCache: new Map(),
  }

  return cachedSnapshot
}

export function getCoverUrlBySlug(slug: string): string | null {
  const key = slug.trim().toLowerCase()
  if (!key) return null
  const snap = buildSnapshot()
  const rec = snap.releaseBySlug.get(key)
  return rec?.raw.coverImageUrl?.trim() || null
}

function computeReleaseSummary(
  r: RawCatalogRelease,
  resolvedSeries: string,
  tracks: RawCatalogTrack[],
  binding: ReleaseBindingInfo | null,
  matchedAlbum: MatchedLocalAlbum | null,
  matchMethod: MatchMethod,
  recommendedUploadFolder: string,
  directTrackMap: Map<string, MatchedLocalTrack>,
  relatedVersionsMap: Map<string, RelatedLocalVersion[]>,
  today: string,
  ignoreOptionalTracks: boolean,
): ReleaseSummary {
  const isFuture = Boolean(r.releaseDate && r.releaseDate > today)

  let countedTracks = 0
  let matchedTracks = 0
  let relatedAltTracks = 0
  for (const t of tracks) {
    if (ignoreOptionalTracks && t.isOptional) continue
    countedTracks++
    if (directTrackMap.has(t.id)) {
      matchedTracks++
    } else if ((relatedVersionsMap.get(t.id)?.length || 0) > 0) {
      relatedAltTracks++
    }
  }

  const hasUploadBinding = binding?.status === "uploaded"

  let status: ReleaseCoverageStatus
  if (matchedAlbum) {
    if (countedTracks === 0 || matchedTracks >= countedTracks) {
      status = "complete"
    } else if (matchedTracks > 0) {
      status = "partial"
    } else {
      // Matched at album level but 0 tracks aligned (e.g. album without parsed track titles or unusual tags)
      status = hasUploadBinding ? "uploaded" : "partial"
    }
  } else if (hasUploadBinding) {
    status = "uploaded"
  } else if (relatedAltTracks > 0) {
    status = "missing_with_alt"
  } else if (isFuture) {
    status = "upcoming"
  } else {
    status = "missing"
  }

  return {
    slug: r.slug,
    canonicalKey: r.canonicalKey,
    brand: r.brand,
    brandLabel: BRAND_META[r.brand]?.shortLabel || r.brand,
    label: r.label,
    source: r.source,
    url: r.url,
    title: r.title,
    series: resolvedSeries,
    mediaType: r.mediaType,
    catalogNumbers: r.catalogNumbers,
    releaseDate: r.releaseDate,
    coverImageUrl: r.coverImageUrl,
    artists: r.artists,
    totalTracks: tracks.length,
    countedTracks,
    matchedTracks,
    relatedAltTracks,
    status,
    matchMethod,
    matchedAlbumName: matchedAlbum?.name || null,
    recommendedUploadFolder,
    contentUpdatedAt: r.contentUpdatedAt,
    firstSeenAt: r.firstSeenAt,
    hasUploadBinding,
  }
}

function summarizeRelease(rec: ComputedReleaseRecord, ignoreOptionalTracks: boolean): ReleaseSummary {
  return ignoreOptionalTracks ? rec.summaryIgnoreOpt : rec.summaryAllTracks
}

export function getLibrarySummary(options?: {
  ignoreOptionalTracks?: boolean
  includeVideo?: boolean
}): LibrarySummary {
  const snap = buildSnapshot()
  const ignoreOptionalTracks = options?.ignoreOptionalTracks ?? true
  const includeVideo = options?.includeVideo ?? false
  const cacheKey = `${ignoreOptionalTracks ? "1" : "0"}:${includeVideo ? "1" : "0"}`
  const cached = snap.librarySummaryCache.get(cacheKey)
  if (cached) return cached

  const filtered = snap.releases.filter(
    (rec) => includeVideo || rec.raw.mediaType === "CD" || rec.raw.mediaType === "Digital",
  )

  const brandMap = new Map<BrandKey, BrandStats>()
  for (const b of BRAND_ORDER) {
    brandMap.set(b, {
      brand: b,
      label: BRAND_META[b].shortLabel,
      total: 0,
      complete: 0,
      partial: 0,
      uploaded: 0,
      missingWithAlt: 0,
      missing: 0,
      upcoming: 0,
      completionRate: 0,
    })
  }

  const years = new Set<string>()
  const totals = {
    total: 0,
    complete: 0,
    partial: 0,
    uploaded: 0,
    missingWithAlt: 0,
    missing: 0,
    upcoming: 0,
    completionRate: 0,
  }

  for (const rec of filtered) {
    const s = summarizeRelease(rec, ignoreOptionalTracks)
    if (s.releaseDate && /^\d{4}/.test(s.releaseDate)) {
      years.add(s.releaseDate.slice(0, 4))
    }
    const bs = brandMap.get(s.brand)!
    bs.total++
    totals.total++
    switch (s.status) {
      case "complete":
        bs.complete++
        totals.complete++
        break
      case "partial":
        bs.partial++
        totals.partial++
        break
      case "uploaded":
        bs.uploaded++
        totals.uploaded++
        break
      case "missing_with_alt":
        bs.missingWithAlt++
        totals.missingWithAlt++
        break
      case "missing":
        bs.missing++
        totals.missing++
        break
      case "upcoming":
        bs.upcoming++
        totals.upcoming++
        break
    }
  }

  const releasedTotal = Math.max(1, totals.total - totals.upcoming)
  totals.completionRate = Math.round(((totals.complete + totals.uploaded) / releasedTotal) * 1000) / 10

  const brands = BRAND_ORDER.map((b) => {
    const bs = brandMap.get(b)!
    const relCount = Math.max(1, bs.total - bs.upcoming)
    bs.completionRate = Math.round(((bs.complete + bs.uploaded) / relCount) * 1000) / 10
    return bs
  }).filter((b) => b.total > 0)

  const result: LibrarySummary = {
    catalogAvailable: snap.catalogAvailable,
    navidromeAvailable: snap.navidromeAvailable,
    navidromeAlbumCount: snap.navAlbumCount,
    navidromeTrackCount: snap.navTrackCount,
    unmatchedAlbumCount: snap.unmatchedNavAlbums.length,
    unmatchedTrackCount: snap.unmatchedNavAlbums.reduce((sum, a) => sum + a.songCount, 0),
    lastCatalogSyncAt: snap.lastCatalogSyncAt,
    navidromeSyncedAt: snap.navidromeSyncedAt,
    ignoreOptionalTracks,
    includeVideo,
    totals,
    brands,
    availableYears: Array.from(years).sort((a, b) => b.localeCompare(a)),
    seriesOrder: loadOfficialSeriesOrder(),
  }
  snap.librarySummaryCache.set(cacheKey, result)
  return result
}

export interface ListReleasesParams {
  brand?: string
  status?: string // all | actionable | missing | missing_with_alt | partial | uploaded | complete | upcoming
  includeVideo?: boolean
  mediaType?: string
  year?: string
  q?: string
  ignoreOptionalTracks?: boolean
  compact?: boolean
  sort?: "release_date_desc" | "release_date_asc" | "updated_desc"
  page?: number
  pageSize?: number
}

function toCompactSummary(s: ReleaseSummary): ReleaseSummary {
  return {
    slug: s.slug,
    canonicalKey: "",
    brand: s.brand,
    brandLabel: s.brandLabel,
    label: "",
    source: "",
    url: "",
    title: s.title,
    series: s.series,
    mediaType: s.mediaType,
    catalogNumbers: s.catalogNumbers.slice(0, 1),
    releaseDate: s.releaseDate,
    coverImageUrl: s.coverImageUrl,
    artists: [],
    totalTracks: s.totalTracks,
    countedTracks: s.countedTracks,
    matchedTracks: s.matchedTracks,
    relatedAltTracks: s.relatedAltTracks,
    status: s.status,
    matchMethod: s.matchMethod,
    matchedAlbumName: null,
    recommendedUploadFolder: s.recommendedUploadFolder,
    contentUpdatedAt: "",
    firstSeenAt: "",
    hasUploadBinding: s.hasUploadBinding,
  }
}

export function listReleases(params: ListReleasesParams = {}): {
  total: number
  page: number
  pageSize: number
  items: ReleaseSummary[]
} {
  const snap = buildSnapshot()
  const ignoreOptional = params.ignoreOptionalTracks ?? true
  const includeVideo = params.includeVideo ?? false
  const qNorm = params.q ? normText(params.q) : ""
  const qRawLower = (params.q || "")
    .trim()
    .toLowerCase()
    .replace(/^(https?:\/\/[^?#]+)\/+$/, "$1")

  const matched: ReleaseSummary[] = []
  for (const rec of snap.releases) {
    const r = rec.raw
    if (!includeVideo && r.mediaType !== "CD" && r.mediaType !== "Digital") continue
    if (params.mediaType && params.mediaType !== "all" && r.mediaType !== params.mediaType) continue
    if (params.brand && params.brand !== "all" && r.brand !== params.brand) continue
    if (params.year && params.year !== "all" && !r.releaseDate.startsWith(params.year)) continue

    const summary = summarizeRelease(rec, ignoreOptional)

    if (params.status && params.status !== "all") {
      if (params.status === "actionable") {
        if (!["missing", "missing_with_alt", "partial"].includes(summary.status)) continue
      } else if (summary.status !== params.status) {
        continue
      }
    }

    if (qNorm || qRawLower) {
      const hit =
        (qNorm && rec.searchNorm.includes(qNorm)) ||
        (qRawLower && rec.searchCatLower.includes(qRawLower))
      if (!hit) continue
    }

    matched.push(summary)
  }

  const sortMode = params.sort || "release_date_desc"
  matched.sort((a, b) => {
    if (sortMode === "release_date_asc") {
      return (a.releaseDate || "9999-99-99").localeCompare(b.releaseDate || "9999-99-99")
    }
    if (sortMode === "updated_desc") {
      return (b.contentUpdatedAt || "").localeCompare(a.contentUpdatedAt || "")
    }
    return (b.releaseDate || "0000-00-00").localeCompare(a.releaseDate || "0000-00-00") || a.slug.localeCompare(b.slug)
  })

  const pageSize = Math.min(Math.max(params.pageSize || 30, 1), 2000)
  const page = Math.max(params.page || 1, 1)
  const start = (page - 1) * pageSize
  const sliced = matched.slice(start, start + pageSize)
  return {
    total: matched.length,
    page,
    pageSize,
    items: params.compact ? sliced.map(toCompactSummary) : sliced,
  }
}

export function getReleaseDetail(slug: string, ignoreOptionalTracks = true): ReleaseDetailResponse | null {
  const key = slug.trim().toLowerCase()
  if (!key) return null
  const snap = buildSnapshot()
  const rec = snap.releaseBySlug.get(key)
  if (!rec) return null

  const summary = summarizeRelease(rec, ignoreOptionalTracks)
  const isUploadedOptimistic = !rec.matchedAlbum && rec.binding?.status === "uploaded"

  const tracks: OfficialTrackView[] = rec.tracks.map((tr) => {
    const matchedTrack = rec.directTrackMap.get(tr.id) || null
    const relatedVersions = rec.relatedVersionsMap.get(tr.id) || []
    let status: OfficialTrackView["status"] = "missing"
    if (matchedTrack) status = "present"
    else if (isUploadedOptimistic) status = "uploaded"
    else if (relatedVersions.length > 0) status = "missing_with_alt"

    return {
      id: tr.id,
      disc: tr.disc,
      number: tr.number,
      title: tr.title,
      artists: tr.artists,
      lyricists: tr.lyricists,
      composers: tr.composers,
      arrangers: tr.arrangers,
      isOffVocal: tr.isOffVocal,
      isDrama: tr.isDrama,
      isOptional: tr.isOptional,
      status,
      matchedTrack,
      relatedVersions,
    }
  })

  // Aggregate related albums summary across all tracks
  const relatedAlbumsMap = new Map<
    string,
    {
      albumId: string
      albumName: string
      samplePath: string
      matchedTrackCount: number
      relationType: "streaming_single" | "other_album"
    }
  >()
  for (const tr of tracks) {
    for (const rv of tr.relatedVersions) {
      const existing = relatedAlbumsMap.get(rv.albumId)
      if (existing) {
        existing.matchedTrackCount++
      } else {
        relatedAlbumsMap.set(rv.albumId, {
          albumId: rv.albumId,
          albumName: rv.albumName,
          samplePath: rv.path,
          matchedTrackCount: 1,
          relationType: rv.relationType,
        })
      }
    }
  }

  return {
    ...summary,
    alternateUrls: rec.raw.alternateUrls,
    priceJpy: rec.raw.priceJpy,
    releaseDateRaw: rec.raw.releaseDateRaw,
    matchedAlbum: rec.matchedAlbum,
    binding: rec.binding,
    tracks: tracks.map(track => ({ ...track, id: Number(track.id) })),
    relatedAlbumsSummary: Array.from(relatedAlbumsMap.values()).sort(
      (a, b) => b.matchedTrackCount - a.matchedTrackCount,
    ),
  }
}

export function getRecentUpdates(options?: {
  limit?: number
  brand?: string
  ignoreOptionalTracks?: boolean
  includeVideo?: boolean
}): RecentUpdateResponseItem[] {
  const snap = buildSnapshot()
  const limit = Math.min(Math.max(options?.limit || 40, 1), 150)
  const ignoreOptional = options?.ignoreOptionalTracks ?? true
  const includeVideo = options?.includeVideo ?? false

  const items: RecentUpdateResponseItem[] = []
  for (const ch of snap.changes) {
    const rec = snap.releaseById.get(ch.releaseId)
    if (!rec) continue
    if (!includeVideo && rec.raw.mediaType !== "CD" && rec.raw.mediaType !== "Digital") continue
    if (options?.brand && options.brand !== "all" && rec.raw.brand !== options.brand) continue
    items.push({
      changeId: ch.id,
      releaseSlug: rec.raw.slug,
      changeType: ch.changeType,
      summary: ch.summary,
      detectedAt: ch.detectedAt,
      release: summarizeRelease(rec, ignoreOptional),
    })
    if (items.length >= limit) break
  }

  return items
}

export function matchLocalInventory(
  inputs: InventoryCandidateInput[],
  ignoreOptionalTracks = true,
): InventoryMatchResult[] {
  const snap = buildSnapshot()
  const musicReleases = snap.releases.filter(
    (r) => r.raw.mediaType === "CD" || r.raw.mediaType === "Digital",
  )

  return inputs.slice(0, 100).map((input) => {
    const candidateName = input.album || input.folder || ""
    const candCats = extractCatalogNumbersFromText(
      `${input.catalogNumber || ""} ${input.album || ""} ${input.folder || ""}`,
    )
    const candNorm = normText(candidateName)
    const candCore = normAlbumCore(candidateName)
    const candVolNums = extractSeriesVolumeNumbers(candidateName)
    const candTrackKeys = new Set((input.tracks || []).map((t) => strictSongKey(t)).filter(Boolean))

    let bestRec: ComputedReleaseRecord | null = null
    let confidence: InventoryMatchResult["confidence"] = "low"
    let bestScore = 0
    let matchReason = ""

    // 1. Catalog number exact hit
    if (candCats.length > 0) {
      for (const rec of musicReleases) {
        if (rec.raw.catalogNumbers.some((c) => candCats.includes(extractPrimaryCatalogBase(c)))) {
          bestRec = rec
          confidence = "high"
          matchReason = `品番精确命中 (${candCats[0]})`
          break
        }
      }
    }

    // 2. Title + track overlap scoring
    if (!bestRec) {
      for (const rec of musicReleases) {
        const rNorm = normText(rec.raw.title)
        const rCore = normAlbumCore(rec.raw.title)
        if (candNorm && candNorm === rNorm) {
          bestRec = rec
          confidence = "high"
          matchReason = "官方专辑标题完全一致"
          break
        }
        if (hasConflictingVolumeNumbers(candVolNums, extractSeriesVolumeNumbers(rec.raw.title))) {
          continue
        }
        const sim = candCore && rCore ? diceSimilarity(candCore, rCore) : 0
        const mainTracks = rec.tracks.filter((t) => !t.isOptional && t.strictKey)
        let ov = 0
        for (const t of mainTracks) {
          if (candTrackKeys.has(t.strictKey)) ov++
        }
        const ovRatio = mainTracks.length > 0 ? ov / mainTracks.length : 0
        const score = candTrackKeys.size > 0 ? 0.55 * sim + 0.45 * ovRatio : sim

        const candContainedInOfficial = candCore.length >= 4 && rCore.includes(candCore)
        const ok =
          sim >= 0.85 ||
          (sim >= 0.62 && ov >= 1) ||
          (ov >= 2 && ovRatio >= 0.5 && (sim >= 0.4 || candContainedInOfficial)) ||
          (ov >= 2 && ovRatio >= 0.85 && candTrackKeys.size >= 2)
        if (ok && score > bestScore) {
          bestScore = score
          bestRec = rec
          confidence = score >= 0.82 || (ov >= 2 && ovRatio >= 0.85 && candContainedInOfficial) ? "high" : "medium"
          matchReason =
            ov > 0
              ? `标题相似度 ${Math.round(sim * 100)}%，主曲目重合 ${ov}/${mainTracks.length}`
              : `标题相似度 ${Math.round(sim * 100)}%`
        }
      }
    }

    if (!bestRec) {
      return {
        input,
        action: "no_official_match",
        confidence: "low",
        reason: "未在官方 Discography 中找到对应 CD/数字发行（可能是流媒体散曲、LIVE 盘或非官方合集）",
      }
    }

    const summary = summarizeRelease(bestRec, ignoreOptionalTracks)
    const missingTracks = bestRec.tracks
      .filter((t) => (!ignoreOptionalTracks || !t.isOptional) && !bestRec!.directTrackMap.has(t.id))
      .map((t) => t.title)

    let action: InventoryMatchResult["action"]
    let reason: string
    if (summary.status === "complete" || summary.status === "uploaded") {
      action = "already_complete"
      reason = `${matchReason}；站内已收录完整（请勿重复覆盖）`
    } else if (summary.status === "partial") {
      action = "upload_partial_tracks"
      reason = `${matchReason}；站内部分缺失，缺少 ${missingTracks.length} 首曲目`
    } else {
      action = "upload_missing_release"
      reason = `${matchReason}；站内缺少本盘（当前状态：${summary.status}），建议补齐`
    }

    return {
      input,
      action,
      confidence,
      reason,
      release: {
        slug: summary.slug,
        brand: summary.brand,
        title: summary.title,
        releaseDate: summary.releaseDate,
        catalogNumbers: summary.catalogNumbers,
        status: summary.status,
        recommendedUploadFolder: summary.recommendedUploadFolder,
        missingTrackTitles: missingTracks,
      },
    }
  })
}

export function listUnmatchedLibraryAlbums(options?: {
  brand?: string
  category?: UnmatchedLibraryAlbum["categoryHint"] | "all"
  q?: string
  includeTracks?: boolean
  page?: number
  pageSize?: number
  limit?: number
}): {
  total: number
  totalTracks: number
  page: number
  pageSize: number
  counts: {
    all: number
    regular_unmatched: number
    solo_or_venue: number
    bd_or_bonus: number
    spinoff_radio_ost: number
    streaming_single: number
    live_or_arrange: number
  }
  brandCounts: Array<{ brand: string; label: string; count: number }>
  items: UnmatchedLibraryAlbum[]
} {
  const snap = buildSnapshot()
  const all = snap.unmatchedNavAlbums

  const counts = {
    all: all.length,
    regular_unmatched: 0,
    solo_or_venue: 0,
    bd_or_bonus: 0,
    spinoff_radio_ost: 0,
    streaming_single: 0,
    live_or_arrange: 0,
  }
  const brandCountMap = new Map<string, number>()
  for (const a of all) {
    counts[a.categoryHint]++
    brandCountMap.set(a.brandHint, (brandCountMap.get(a.brandHint) || 0) + 1)
  }

  let items = all
  if (options?.brand && options.brand !== "all") {
    items = items.filter((a) => a.brandHint === options.brand)
  }
  if (options?.category && options.category !== "all") {
    items = items.filter((a) => a.categoryHint === options.category)
  }

  const qRaw = (options?.q || "").trim().toLowerCase()
  const qNorm = qRaw ? normText(qRaw) : ""
  if (qRaw) {
    items = items.filter((a) => {
      if (a.name.toLowerCase().includes(qRaw)) return true
      if (a.albumArtist.toLowerCase().includes(qRaw)) return true
      if (a.folderPath.toLowerCase().includes(qRaw)) return true
      if (a.catalogNum.toLowerCase().includes(qRaw)) return true
      if (qNorm && normText(a.name).includes(qNorm)) return true
      if (a.tracks?.some((t) => t.title.toLowerCase().includes(qRaw) || t.path.toLowerCase().includes(qRaw))) {
        return true
      }
      return false
    })
  }

  const totalTracks = items.reduce((sum, a) => sum + a.songCount, 0)
  const includeTracks = options?.includeTracks ?? false
  const pageSize = Math.min(Math.max(options?.pageSize || options?.limit || 50, 1), 500)
  const page = Math.max(options?.page || 1, 1)
  const start = (page - 1) * pageSize
  const sliced = items.slice(start, start + pageSize).map((a) => {
    if (includeTracks) return a
    const { tracks: _tracks, ...rest } = a
    return rest
  })

  const brandOrderKeys = [...BRAND_ORDER, "unknown"]
  const brandCounts = brandOrderKeys
    .filter((b) => (brandCountMap.get(b) || 0) > 0)
    .map((b) => ({
      brand: b,
      label: b === "unknown" ? "未分类" : BRAND_META[b as BrandKey]?.shortLabel || b,
      count: brandCountMap.get(b) || 0,
    }))

  return {
    total: items.length,
    totalTracks,
    page,
    pageSize,
    counts,
    brandCounts,
    items: sliced,
  }
}

export function recordUploadBinding(releaseSlug: string, uploadFolder: string): boolean {
  const cleanSlug = releaseSlug.trim()
  if (!cleanSlug) return false
  const dbPath = getCatalogDbPath()
  if (!fs.existsSync(dbPath)) return false

  try {
    const db = openSqliteReadWrite(dbPath)
    try {
      const row = db
        .prepare("SELECT id FROM releases WHERE slug = ? COLLATE NOCASE")
        .get(cleanSlug) as { id?: number } | undefined
      const releaseId = row?.id ? Number(row.id) : 0
      if (!Number.isInteger(releaseId) || releaseId <= 0) return false

      const now = new Date().toISOString()
      db.prepare(
        `INSERT INTO release_bindings (release_id, navidrome_album_id, upload_folder, status, note, updated_at)
         VALUES (?, NULL, ?, 'uploaded', 'Uploaded via music-upload-service', ?)
         ON CONFLICT(release_id) DO UPDATE SET
           upload_folder = excluded.upload_folder,
           status = CASE WHEN release_bindings.status = 'manual_bound' THEN 'manual_bound' ELSE 'uploaded' END,
           updated_at = excluded.updated_at`,
      ).run(releaseId, uploadFolder, now)
    } finally {
      db.close()
    }
    invalidateMatcherCache()
    return true
  } catch (err) {
    console.error("Failed to record upload binding:", err)
    return false
  }
}
