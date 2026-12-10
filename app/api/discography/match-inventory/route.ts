import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { matchLocalInventory } from "@/lib/discography/matcher"

export const dynamic = "force-dynamic"

const BodySchema = z.object({
  ignoreOptionalTracks: z.boolean().optional().default(true),
  items: z
    .array(
      z.object({
        album: z.string().optional(),
        folder: z.string().optional(),
        catalogNumber: z.string().optional(),
        tracks: z.array(z.string()).optional(),
      }),
    )
    .max(100),
})

export async function POST(request: NextRequest) {
  try {
    const json = await request.json()
    const parsed = BodySchema.safeParse(json)
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid request payload", details: parsed.error.flatten() },
        { status: 400 },
      )
    }

    const results = matchLocalInventory(parsed.data.items, parsed.data.ignoreOptionalTracks)
    return NextResponse.json({
      total: results.length,
      uploadEndpoint: "/api/files/upload",
      results,
    })
  } catch (error) {
    console.error("Failed to match local inventory:", error)
    return NextResponse.json({ error: "Failed to match inventory" }, { status: 500 })
  }
}
