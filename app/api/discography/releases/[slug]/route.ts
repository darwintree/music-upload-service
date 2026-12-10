import { NextRequest, NextResponse } from "next/server"
import { getReleaseDetail } from "@/lib/discography/matcher"

export const dynamic = "force-dynamic"

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ slug: string }> },
) {
  try {
    const { slug } = await context.params
    const cleanSlug = decodeURIComponent(slug || "").trim()
    if (!cleanSlug || cleanSlug.length > 120) {
      return NextResponse.json({ error: "Invalid release slug" }, { status: 400 })
    }

    const ignoreOptional = request.nextUrl.searchParams.get("ignoreOptional") !== "false"
    const detail = getReleaseDetail(cleanSlug, ignoreOptional)
    if (!detail) {
      return NextResponse.json({ error: "Release not found" }, { status: 404 })
    }
    return NextResponse.json(detail)
  } catch (error) {
    console.error("Failed to load release detail:", error)
    return NextResponse.json({ error: "Failed to load release detail" }, { status: 500 })
  }
}
