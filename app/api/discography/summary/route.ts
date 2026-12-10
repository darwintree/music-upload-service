import { NextRequest, NextResponse } from "next/server"
import { getLibrarySummary } from "@/lib/discography/matcher"

export const dynamic = "force-dynamic"

export async function GET(request: NextRequest) {
  try {
    const sp = request.nextUrl.searchParams
    const ignoreOptionalTracks = sp.get("ignoreOptional") !== "false"
    const includeVideo = sp.get("includeVideo") === "true"
    const summary = getLibrarySummary({ ignoreOptionalTracks, includeVideo })
    return NextResponse.json(summary)
  } catch (error) {
    console.error("Failed to compute discography summary:", error)
    return NextResponse.json({ error: "Failed to load discography summary" }, { status: 500 })
  }
}
