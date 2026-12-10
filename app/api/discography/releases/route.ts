import { NextRequest, NextResponse } from "next/server"
import { listReleases } from "@/lib/discography/matcher"

export const dynamic = "force-dynamic"

export async function GET(request: NextRequest) {
  try {
    const sp = request.nextUrl.searchParams
    const sortRaw = sp.get("sort")
    const sort =
      sortRaw === "release_date_asc" || sortRaw === "updated_desc"
        ? sortRaw
        : "release_date_desc"

    const result = listReleases({
      brand: sp.get("brand") || "all",
      status: sp.get("status") || "all",
      mediaType: sp.get("mediaType") || "all",
      includeVideo: sp.get("includeVideo") === "true",
      year: sp.get("year") || "all",
      q: sp.get("q") || "",
      ignoreOptionalTracks: sp.get("ignoreOptional") !== "false",
      compact: sp.get("compact") === "1" || sp.get("compact") === "true",
      sort,
      page: Number.parseInt(sp.get("page") || "1", 10) || 1,
      pageSize: Number.parseInt(sp.get("pageSize") || "30", 10) || 30,
    })

    return NextResponse.json(result)
  } catch (error) {
    console.error("Failed to list discography releases:", error)
    return NextResponse.json({ error: "Failed to list releases" }, { status: 500 })
  }
}
