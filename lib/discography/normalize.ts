import type { BrandKey } from "@/types/discography"
import { BRAND_META as officialBrands } from "imas-music-metadata/core"

export {
  BRAND_ORDER, CATALOG_RE, OFFVOCAL_RE, DRAMA_RE, NON_ORIGINAL_AUDIO_RE,
  isOffVocalTitle, isDramaTitle, normText, cleanOfficialAlbumTitleForTag,
  normAlbumCore, strictSongKey, strictSongParts, extractSeriesVolumeNumbers,
  extractPrimaryCatalogBase, expandCatalogRange, extractCatalogNumbersFromText, diceSimilarity,
} from "imas-music-metadata/core"

export const BRAND_META: Record<BrandKey, { label: string; shortLabel: string; uploadDir: string }> = {
  "765pro": { ...officialBrands["765pro"], uploadDir: "765" },
  dearly_stars: { ...officialBrands["dearly_stars"], uploadDir: "765" },
  cinderella_girls: { ...officialBrands["cinderella_girls"], uploadDir: "cg" },
  million_live: { ...officialBrands["million_live"], uploadDir: "ml" },
  sidem: { ...officialBrands["sidem"], uploadDir: "sidem" },
  shiny_colors: { ...officialBrands["shiny_colors"], uploadDir: "sc" },
  gakuen: { ...officialBrands["gakuen"], uploadDir: "gakuen" },
  va_liv: { ...officialBrands["va_liv"], uploadDir: "va-liv" },
  cross_brand: { ...officialBrands["cross_brand"], uploadDir: "colab" },
}

const UNMATCHED_SOLO_VENUE_RE =
  /solo\s*collection|special\s*solo\s*records|ソロコレ|会場オリジナル|会場限定|武道館|twin\s*live|hotchpotch|初星宴舞|sunrich\s*colorful|never\s*end\s*idol|producer\s*meeting|m@sters\s*of\s*idol\s*world|we\s*are\s*m@sterpiece|to\s*d@nce\s*to|unit\s*collection|1st\s*stage|gratitude\s*[～〜~]|はんげつであえたら|oathone|楽曲シャッフル大作戦|h@ppiness\s*new\s*ye@r|your\s*song/i

const UNMATCHED_BD_BONUS_RE =
  /blu-?ray|dvd|第[1-9１-９]巻|劇場\s*(?:1st|2nd|3rd|climax)|wild\s*wind\s*girl|after20|u149\s*\(\d+\)|manga|特装版|特典\s*cd|オリジナル\s*cd|original\s*cd\s*series|ボーカル\s*cd|perfect\s*idol|コラボ\s*cd|古今東西ちょちょいのちょい|スパイスパラダイス|サガン鳥栖|バンプレスト|pop\s*links\s*tune|poplinks\s*tune|朝焼けは黄金色|anim@tion\s*vocal\s*cd|animation\s*project\s*00|animation\s*project\s*original/i

const UNMATCHED_SPINOFF_RADIO_OST_RE =
  /petit\s*idolm@ster|ぷちます|ぷちどる|xenoglossia|아이돌마스터|real\s*girls\s*project|961\s*production|radio|ラジオ|station!!!|im@studio|cinderella\s*party|sound\s*track|\bost\b|\bbgm\b|idre@mlost|master\s*box|instrumental\s*collection|off\s*vocal\s*collection/i

export type UnmatchedCategoryKey =
  | "regular_unmatched"
  | "solo_or_venue"
  | "bd_or_bonus"
  | "spinoff_radio_ost"
  | "streaming_single"
  | "live_or_arrange"

export function classifyUnmatchedAlbum(params: {
  name: string
  folderPath: string
  isNonOriginal: boolean
  isSingleLike: boolean
}): UnmatchedCategoryKey {
  if (params.isNonOriginal) return "live_or_arrange"
  if (params.isSingleLike) return "streaming_single"
  const blob = `${params.name} ${params.folderPath}`.normalize("NFKC")
  if (UNMATCHED_SOLO_VENUE_RE.test(blob)) return "solo_or_venue"
  if (UNMATCHED_BD_BONUS_RE.test(blob)) return "bd_or_bonus"
  if (UNMATCHED_SPINOFF_RADIO_OST_RE.test(blob)) return "spinoff_radio_ost"
  return "regular_unmatched"
}

let cachedCustomBrandRules: Array<[BrandKey, string[]]> | null = null

function getCustomBrandPathRules(): Array<[BrandKey, string[]]> {
  if (cachedCustomBrandRules !== null) return cachedCustomBrandRules
  const raw = typeof process !== "undefined" ? process.env.BRAND_PATH_RULES : undefined
  if (!raw || !raw.trim()) {
    cachedCustomBrandRules = []
    return cachedCustomBrandRules
  }
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>
    const entries: Array<[BrandKey, string[]]> = []
    for (const [brand, patterns] of Object.entries(parsed)) {
      if (!(brand in BRAND_META) || !Array.isArray(patterns)) continue
      const clean = patterns.map((p) => String(p).trim().toLowerCase()).filter(Boolean)
      if (clean.length > 0) entries.push([brand as BrandKey, clean])
    }
    cachedCustomBrandRules = entries
  } catch {
    cachedCustomBrandRules = []
  }
  return cachedCustomBrandRules
}

export function inferNavidromeBrand(pathStr: string): BrandKey | "unknown" {
  const p = (pathStr || "").toLowerCase()

  for (const [brand, patterns] of getCustomBrandPathRules()) {
    if (patterns.some((pat) => p.includes(pat))) {
      return brand
    }
  }

  if (p.includes("cinderella") || p.startsWith("uploads/cg/")) return "cinderella_girls"
  if (p.includes("million") || p.startsWith("uploads/ml/")) return "million_live"
  if (p.includes("sidem") || p.startsWith("uploads/sidem/")) return "sidem"
  if (p.includes("shiny") || p.startsWith("uploads/sc/")) return "shiny_colors"
  if (p.includes("gakuen") || p.startsWith("uploads/gakuen/")) return "gakuen"
  if (p.includes("va-liv") || p.includes("vα-liv") || p.startsWith("uploads/va-liv/")) return "va_liv"
  if (p.includes("765pro") || p.startsWith("uploads/765/")) return "765pro"
  if (p.startsWith("colab/") || p.startsWith("uploads/colab/")) return "cross_brand"
  return "unknown"
}

export function sanitizeFolderSegment(name: string): string {
  return name
    .normalize("NFC")
    .replace(/[\\/:*?"<>|\0]+/g, " ")
    .replace(/\.\./g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120)
}

export function buildRecommendedUploadFolder(brand: BrandKey, title: string, catalogNumbers: string[]): string {
  const brandDir = BRAND_META[brand]?.uploadDir || "other"
  const safeTitle = sanitizeFolderSegment(title) || catalogNumbers[0] || "untitled"
  return `/${brandDir}/${safeTitle}`
}
