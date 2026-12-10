import fs from "fs/promises"
import path from "path"
import crypto from "crypto"
import sharp from "sharp"
import { NextRequest, NextResponse } from "next/server"
import { getCatalogDbPath } from "@/lib/discography/sqlite"
import { getCoverUrlBySlug } from "@/lib/discography/matcher"

export const dynamic = "force-dynamic"

// Keep libvips memory footprint low on Raspberry Pi
sharp.concurrency(2)
sharp.cache(false)

const ALLOWED_COVER_HOSTS = new Set([
  "columbia.jp",
  "www.columbia.jp",
  "cinderellagirls.idolmaster-official.jp",
  "lantis.jp",
  "www.lantis.jp",
  "shinycolors.lantis.jp",
  "gakuen-label.idolmaster-official.jp",
  "idolmaster-official.jp",
  "images.microcms-assets.io",
])

const MAX_IMAGE_BYTES = 10 * 1024 * 1024 // 10MB
const MAX_UPSTREAM_CONCURRENCY = 8
const THUMB_DIMENSION = 240

const MIME_TO_EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/avif": "avif",
}

const EXT_TO_MIME: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  avif: "image/avif",
}

interface CoverPayload {
  buf: Buffer
  mime: string
}

const inFlightOriginals = new Map<string, Promise<CoverPayload | null>>()
const inFlightThumbs = new Map<string, Promise<CoverPayload | null>>()
const resolvedOriginalPathCache = new Map<string, { filePath: string; mime: string }>()
const resolvedThumbPathCache = new Set<string>()

let activeUpstreamFetches = 0
const upstreamWaitQueue: Array<() => void> = []

async function withUpstreamSlot<T>(fn: () => Promise<T>): Promise<T> {
  if (activeUpstreamFetches >= MAX_UPSTREAM_CONCURRENCY) {
    await new Promise<void>((resolve) => upstreamWaitQueue.push(resolve))
  }
  activeUpstreamFetches++
  try {
    return await fn()
  } finally {
    activeUpstreamFetches--
    const next = upstreamWaitQueue.shift()
    if (next) next()
  }
}

function getCoversDir(): string {
  return path.join(path.dirname(getCatalogDbPath()), "covers")
}

function getThumbsDir(): string {
  return path.join(getCoversDir(), "thumbs")
}

async function writeFileAtomic(targetPath: string, buf: Buffer): Promise<void> {
  await fs.mkdir(path.dirname(targetPath), { recursive: true })
  const tmpPath = `${targetPath}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 6)}.tmp`
  await fs.writeFile(tmpPath, buf)
  await fs.rename(tmpPath, targetPath)
}

async function readCachedOriginal(coversDir: string, hash: string): Promise<CoverPayload | null> {
  const known = resolvedOriginalPathCache.get(hash)
  if (known) {
    try {
      const buf = await fs.readFile(known.filePath)
      if (buf.length > 0) return { buf, mime: known.mime }
    } catch {
      resolvedOriginalPathCache.delete(hash)
    }
  }

  for (const ext of ["jpg", "png", "webp", "gif", "avif"]) {
    const candidate = path.join(coversDir, `${hash}.${ext}`)
    try {
      const buf = await fs.readFile(candidate)
      if (buf.length > 0) {
        const mime = EXT_TO_MIME[ext] || "image/jpeg"
        resolvedOriginalPathCache.set(hash, { filePath: candidate, mime })
        return { buf, mime }
      }
    } catch {
      // miss
    }
  }
  return null
}

async function fetchAndCacheOriginal(
  coverUrl: string,
  coversDir: string,
  hash: string,
): Promise<CoverPayload | null> {
  let parsed: URL
  try {
    parsed = new URL(coverUrl)
  } catch {
    return null
  }

  if (
    (parsed.protocol !== "https:" && parsed.protocol !== "http:") ||
    !ALLOWED_COVER_HOSTS.has(parsed.hostname.toLowerCase())
  ) {
    return null
  }

  return withUpstreamSlot(async () => {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 12_000)

    try {
      let currentUrl = parsed
      let resp: Response | null = null

      // Manual redirect loop: validate protocol & host allowlist on every hop to prevent SSRF bypass
      for (let hop = 0; hop <= 3; hop++) {
        resp = await fetch(currentUrl.toString(), {
          signal: controller.signal,
          headers: {
            "User-Agent": "Mozilla/5.0 (compatible; ImasDiscographyCoverCache/1.0)",
            Accept: "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
          },
          redirect: "manual",
        })

        if (resp.status >= 300 && resp.status < 400) {
          const loc = resp.headers.get("location")
          if (!loc || hop === 3) return null
          let nextUrl: URL
          try {
            nextUrl = new URL(loc, currentUrl)
          } catch {
            return null
          }
          if (
            (nextUrl.protocol !== "https:" && nextUrl.protocol !== "http:") ||
            !ALLOWED_COVER_HOSTS.has(nextUrl.hostname.toLowerCase())
          ) {
            return null
          }
          currentUrl = nextUrl
          continue
        }
        break
      }

      if (!resp || !resp.ok) return null

      const rawCt = (resp.headers.get("content-type") || "").split(";")[0].trim().toLowerCase()
      const ext = MIME_TO_EXT[rawCt]
      if (!ext) return null

      const arrayBuf = await resp.arrayBuffer()
      if (arrayBuf.byteLength === 0 || arrayBuf.byteLength > MAX_IMAGE_BYTES) return null

      const buf = Buffer.from(arrayBuf)
      const finalPath = path.join(coversDir, `${hash}.${ext}`)
      await writeFileAtomic(finalPath, buf)

      const mime = EXT_TO_MIME[ext] || rawCt
      resolvedOriginalPathCache.set(hash, { filePath: finalPath, mime })
      return { buf, mime }
    } catch {
      return null
    } finally {
      clearTimeout(timeout)
    }
  })
}

async function getOrFetchOriginal(coverUrl: string, coversDir: string, hash: string): Promise<CoverPayload | null> {
  const cached = await readCachedOriginal(coversDir, hash)
  if (cached) return cached

  let pending = inFlightOriginals.get(hash)
  if (!pending) {
    pending = fetchAndCacheOriginal(coverUrl, coversDir, hash).finally(() => {
      inFlightOriginals.delete(hash)
    })
    inFlightOriginals.set(hash, pending)
  }
  return pending
}

async function getOrGenerateThumb(
  coverUrl: string,
  coversDir: string,
  thumbsDir: string,
  hash: string,
): Promise<CoverPayload | null> {
  const thumbPath = path.join(thumbsDir, `${hash}.webp`)
  if (resolvedThumbPathCache.has(hash)) {
    try {
      const buf = await fs.readFile(thumbPath)
      if (buf.length > 0) return { buf, mime: "image/webp" }
    } catch {
      resolvedThumbPathCache.delete(hash)
    }
  } else {
    try {
      const buf = await fs.readFile(thumbPath)
      if (buf.length > 0) {
        resolvedThumbPathCache.add(hash)
        return { buf, mime: "image/webp" }
      }
    } catch {
      // miss
    }
  }

  let pending = inFlightThumbs.get(hash)
  if (!pending) {
    pending = (async (): Promise<CoverPayload | null> => {
      const original = await getOrFetchOriginal(coverUrl, coversDir, hash)
      if (!original) return null

      try {
        const thumbBuf = await sharp(original.buf)
          .rotate()
          .resize(THUMB_DIMENSION, THUMB_DIMENSION, {
            fit: "cover",
            position: "centre",
            withoutEnlargement: true,
          })
          .webp({ quality: 80, effort: 4 })
          .toBuffer()

        if (thumbBuf.length > 0) {
          await writeFileAtomic(thumbPath, thumbBuf)
          resolvedThumbPathCache.add(hash)
          return { buf: thumbBuf, mime: "image/webp" }
        }
      } catch (err) {
        console.warn(`Thumbnail generation failed for ${hash}, falling back to original:`, err)
      }
      // Graceful fallback to original image so covers never break
      return original
    })().finally(() => {
      inFlightThumbs.delete(hash)
    })
    inFlightThumbs.set(hash, pending)
  }

  return pending
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ slug: string }> },
) {
  const { slug } = await context.params
  const cleanSlug = decodeURIComponent(slug || "").trim()
  if (!cleanSlug || cleanSlug.length > 120) {
    return new NextResponse(null, { status: 400 })
  }

  const coverUrl = getCoverUrlBySlug(cleanSlug)
  if (!coverUrl) {
    return new NextResponse(null, { status: 404 })
  }

  const wantsThumb = request.nextUrl.searchParams.get("size") === "thumb"
  const hash = crypto.createHash("sha256").update(coverUrl).digest("hex").slice(0, 24)
  const etag = wantsThumb ? `"${hash}-thumb"` : `"${hash}"`

  if (request.headers.get("if-none-match") === etag) {
    return new NextResponse(null, {
      status: 304,
      headers: {
        ETag: etag,
        "Cache-Control": "public, max-age=604800, immutable",
      },
    })
  }

  const coversDir = getCoversDir()
  const result = wantsThumb
    ? await getOrGenerateThumb(coverUrl, coversDir, getThumbsDir(), hash)
    : await getOrFetchOriginal(coverUrl, coversDir, hash)

  if (!result) {
    return new NextResponse(null, {
      status: 404,
      headers: { "Cache-Control": "public, max-age=300" },
    })
  }

  return new NextResponse(new Uint8Array(result.buf), {
    status: 200,
    headers: {
      "Content-Type": result.mime,
      "Content-Length": String(result.buf.length),
      ETag: etag,
      "Cache-Control": "public, max-age=604800, immutable",
    },
  })
}
