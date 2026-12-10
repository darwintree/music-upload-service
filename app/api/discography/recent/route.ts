import { NextRequest, NextResponse } from "next/server"
import { getRecentUpdates } from "@/lib/discography/matcher"

export const dynamic = "force-dynamic"

export async function GET(request: NextRequest) {
  try {
    const sp = request.nextUrl.searchParams
    const items = getRecentUpdates({
      limit: Number.parseInt(sp.get("limit") || "50", 10) || 50,
      brand: sp.get("brand") || "all",
      ignoreOptionalTracks: sp.get("ignoreOptional") !== "false",
      includeVideo: sp.get("includeVideo") === "true",
    })
    return NextResponse.json({ total: items.length, items })
  } catch (error) {
    console.error("Failed to load recent updates:", error)
    return NextResponse.json({ error: "Failed to load recent updates" }, { status: 500 })
  }
}
