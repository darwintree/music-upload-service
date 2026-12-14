import { NextRequest, NextResponse } from "next/server"
import { listUnmatchedLibraryAlbums } from "@/lib/discography/matcher"
import type { UnmatchedLibraryAlbum } from "@/types/discography"

export const dynamic = "force-dynamic"

const VALID_CATEGORIES = new Set([
  "all",
  "regular_unmatched",
  "solo_or_venue",
  "bd_or_bonus",
  "spinoff_radio_ost",
  "streaming_single",
  "live_or_arrange",
])

export async function GET(request: NextRequest) {
  try {
    const sp = request.nextUrl.searchParams
    const brand = sp.get("brand") || "all"
    const rawCat = sp.get("category") || "all"
    const category = (VALID_CATEGORIES.has(rawCat) ? rawCat : "all") as
      | UnmatchedLibraryAlbum["categoryHint"]
      | "all"
    const q = sp.get("q") || ""
    const page = Number.parseInt(sp.get("page") || "1", 10) || 1
    const pageSize = Number.parseInt(sp.get("pageSize") || "100", 10) || 100
    const includeTracks = sp.get("includeTracks") !== "false"

    const data = listUnmatchedLibraryAlbums({
      brand,
      category,
      q,
      includeTracks,
      page,
      pageSize,
    })

    return NextResponse.json(data)
  } catch (error) {
    console.error("Failed to list unmatched library albums:", error)
    return NextResponse.json({ error: "Failed to list unmatched library albums" }, { status: 500 })
  }
}
