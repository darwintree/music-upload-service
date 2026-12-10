import type { BrandKey } from "@/types/discography"

export const BRAND_META: Record<BrandKey, { label: string; shortLabel: string; uploadDir: string }> = {
  "765pro": { label: "765PRO ALLSTARS", shortLabel: "765PRO", uploadDir: "765" },
  dearly_stars: { label: "Dearly Stars", shortLabel: "DS", uploadDir: "765" },
  cinderella_girls: { label: "シンデレラガールズ", shortLabel: "灰姑娘", uploadDir: "cg" },
  million_live: { label: "ミリオンライブ！", shortLabel: "百万", uploadDir: "ml" },
  sidem: { label: "SideM", shortLabel: "SideM", uploadDir: "sidem" },
  shiny_colors: { label: "シャイニーカラーズ", shortLabel: "闪耀色彩", uploadDir: "sc" },
  gakuen: { label: "学園アイドルマスター", shortLabel: "学园", uploadDir: "gakuen" },
  va_liv: { label: "vα-liv", shortLabel: "vα-liv", uploadDir: "va-liv" },
  cross_brand: { label: "跨企划 / 联合", shortLabel: "跨企划", uploadDir: "colab" },
}

export const BRAND_ORDER: BrandKey[] = [
  "765pro",
  "cinderella_girls",
  "million_live",
  "sidem",
  "shiny_colors",
  "gakuen",
  "va_liv",
  "dearly_stars",
  "cross_brand",
]

export const CATALOG_RE =
  /(?:COC[CXZ]|COZ[CX]|CO[XB]C|SACX|XT|TDCD|EYCA|LAC[AMZ]|LAB[XMZ]|LZM|LZC|BCXA|BCBA|ASNE|ASN|BNE|BNG|GNCA|ANZX|ANZB)[-_]?\d{3,6}/gi

export const OFFVOCAL_RE =
  /off\s*vocal|オリジナル[・\s]*カラオケ|カラオケ|karaoke|instrumental|\binst\.?\b/i

export const DRAMA_RE =
  /ドラマ|drama|番外編|プロローグ|エピローグ|トーク|\btalk\b|ミニドラマ|オーディオドラマ|ご挨拶|ボーナス[・\s]*ドラマ/i

const BONUS_TAG_RE = /\s*[\[\(（【]\s*bonus\s*track\s*[\]\)）】]\s*/gi
const MASTER_VER_RE = /[\(\[（【]?\s*M@STER\s*VERSION\s*[\)\]）】]?/gi

// 排除真正的演唱会实录 / MOIW / 钢琴改编 / 交响音乐会等非原版录音目录参与普通 CD 匹配与流媒体同曲关联
// 注意：绝不裸匹配 \blive\b，否则会误杀 MILLION LIVE! / LIVE THE@TER / MASTER LIVE 等正常录音室专辑目录
export const NON_ORIGINAL_AUDIO_RE =
  /moiw|blu-?ray\s*audio|live\s*(?:audio|bd|blu-?ray)|ライブ音源|orchestra\s*concert|piano\s*collection|\borchestra\b|non-stop\s*mix|8-?bit/i

const VARIANT_QUALIFIERS: Array<[string, RegExp]> = [
  ["offvocal", OFFVOCAL_RE],
  ["game_ver", /game\s*ver|ゲーム\s*ver|ゲームバージョン|game\s*size/i],
  ["solo", /solo\s*ver|ソロ[・\s]*リミックス|ソロ\s*ver|ソロバージョン/i],
  ["remix", /remix|リミックス|arrange|アレンジ|8-?bit|piano\s*ver|acoustic/i],
  ["live", /\blive\b|ライブ|＠.*公演|ツアー/i],
  ["short", /short\s*ver|ショート|tv\s*size|\bedit\b/i],
  ["char_ver", /[\(\[「【][^)\]」】]{1,25}\s*(?:ver\.?|バージョン)[\)\]」】]/i],
]

export function isOffVocalTitle(title: string): boolean {
  return OFFVOCAL_RE.test(title.normalize("NFKC"))
}

export function isDramaTitle(title: string): boolean {
  return DRAMA_RE.test(title.normalize("NFKC"))
}

export function normText(input: string | null | undefined): string {
  if (!input) return ""
  let s = input.normalize("NFKC").toLowerCase()
  s = s.replace(BONUS_TAG_RE, "")
  s = s.replace(/[’‘]/g, "'").replace(/[“”]/g, '"')
  s = s.replace(/[\s\u3000・･!！?？「」『』【】()（）\[\]～〜~ー\-_.,:：/／&＆"'☆♡♪★◎●○◆◇■□※]+/g, "")
  return s
}

const ALBUM_WORK_PREFIX_RE =
  /^(?:(?:TVアニメ|アニメ|GAME|ゲーム|劇場版|アプリ|ラジオ|Webアニメ)\s*)?『[^』]{3,60}』\s*(?=\S)/i

export function cleanOfficialAlbumTitleForTag(title: string): string {
  const nfkc = (title || "").normalize("NFC").trim()
  const stripped = nfkc.replace(ALBUM_WORK_PREFIX_RE, "").trim()
  return stripped.replace(/^THE\s+(?:iDOLM@STER|IDOLM＠STER)(?=\s|$)/, "THE IDOLM@STER")
}

export function normAlbumCore(input: string | null | undefined): string {
  if (!input) return ""
  let s = input.normalize("NFKC").trim()
  // 剥离 Lantis / 官网常见的开头作品书名号前缀（如『アイドルマスター ミリオンライブ! シアターデイズ』、GAME『...』、TVアニメ『...』）
  s = s.replace(ALBUM_WORK_PREFIX_RE, "")
  s = s.replace(/^the\s+idolm@ster\s+/i, "")
  s = s.replace(/^(?:cinderella\s+girls|million\s+live!?|shiny\s+colors|sidem)\s+/i, "")
  s = s.replace(/^アイドルマスター\s*(?:シンデレラガールズ|ミリオンライブ!|シャイニーカラーズ|SideM)?\s*/, "")
  return normText(s)
}

/**
 * 严格同录音曲目键：仅允许 (M@STER VERSION) 与无后缀原版互通，
 * 其他任何版本限定词（Solo / Game Ver / Off Vocal / Remix / LIVE / 角色 Ver）必须两边一致。
 */
export function strictSongKey(title: string | null | undefined): string {
  const nfkc = (title || "").normalize("NFKC").replace(BONUS_TAG_RE, "")
  const withoutMaster = nfkc.replace(MASTER_VER_RE, "")
  const quals: string[] = []
  for (const [name, pat] of VARIANT_QUALIFIERS) {
    if (pat.test(withoutMaster)) {
      quals.push(name)
    }
  }
  const base = normText(withoutMaster)
  if (!base) return ""
  return `${base}|${quals.sort().join(",")}`
}

export function strictSongParts(key: string): { base: string; quals: string } {
  const idx = key.indexOf("|")
  if (idx < 0) return { base: key, quals: "" }
  return { base: key.slice(0, idx), quals: key.slice(idx + 1) }
}

/**
 * 提取系列卷号（如 "01", "15", "Vol.2"），防止把 15 卷模糊误匹配到 01 卷。
 */
export function extractSeriesVolumeNumbers(title: string): string[] {
  const nfkc = title.normalize("NFKC")
  // 排除年份 (2005-2035)、765/876/961/315/283 企划号、U149、1st/2nd 等
  const cleaned = nfkc.replace(/\b(?:20\d{2}|765|876|961|315|283|149|346)\b/g, " ")
  const matches = cleaned.match(/(?:vol\.?\s*|no\.?\s*|#|\b)(\d{1,3})\b/gi) || []
  const nums = matches
    .map((m) => m.replace(/\D/g, ""))
    .filter((d) => d.length > 0)
    .map((d) => String(Number.parseInt(d, 10)))
  return Array.from(new Set(nums))
}

export function extractPrimaryCatalogBase(catalog: string): string {
  const nfkc = (catalog || "").normalize("NFKC").trim().toUpperCase().replace(/_/g, "-")
  const beforeRange = nfkc.split(/[～〜~→]/)[0]
  // 剥离尾部连字符区间后缀（如 COCC-18293-5 -> COCC-18293，LABX-8814-8816 -> LABX-8814）
  const m = beforeRange.match(/^([A-Z]{2,5}-\d{3,6})(?:-\d{1,6})?$/)
  return m ? m[1] : beforeRange
}

export function extractCatalogNumbersFromText(input: string): string[] {
  const nfkc = (input || "").normalize("NFKC")
  const found: string[] = []
  const seen = new Set<string>()
  for (const m of nfkc.matchAll(CATALOG_RE)) {
    const val = extractPrimaryCatalogBase(m[0])
    if (val && !seen.has(val)) {
      seen.add(val)
      found.push(val)
    }
  }
  return found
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

export function diceSimilarity(a: string, b: string): number {
  if (!a || !b) return 0
  if (a === b) return 1
  if (a.length < 2 || b.length < 2) return a === b ? 1 : 0

  const bigramsA = new Map<string, number>()
  for (let i = 0; i < a.length - 1; i++) {
    const bg = a.slice(i, i + 2)
    bigramsA.set(bg, (bigramsA.get(bg) || 0) + 1)
  }

  let intersection = 0
  for (let i = 0; i < b.length - 1; i++) {
    const bg = b.slice(i, i + 2)
    const count = bigramsA.get(bg) || 0
    if (count > 0) {
      intersection++
      bigramsA.set(bg, count - 1)
    }
  }
  return (2 * intersection) / (a.length - 1 + (b.length - 1))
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
