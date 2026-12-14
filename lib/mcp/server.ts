import { z } from "zod"
import {
  getLibrarySummary,
  getRecentUpdates,
  getReleaseDetail,
  listReleases,
  listUnmatchedLibraryAlbums,
  matchLocalInventory,
} from "@/lib/discography/matcher"
import { cleanOfficialAlbumTitleForTag } from "@/lib/discography/normalize"

export interface JsonRpcRequest {
  jsonrpc?: string
  id?: string | number | null
  method: string
  params?: Record<string, unknown>
}

export interface JsonRpcResponse {
  jsonrpc: "2.0"
  id: string | number | null
  result?: unknown
  error?: {
    code: number
    message: string
    data?: unknown
  }
}

const SUPPORTED_VERSIONS = new Set(["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"])
const DEFAULT_PROTOCOL_VERSION = "2025-03-26"

const READ_ONLY_ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
}

export const MCP_TOOLS = [
  {
    name: "get_library_summary",
    description:
      "获取偶像大师全系列官方 Discography 与私有 Navidrome 曲库的总体收录进度、各品牌缺失统计与最近同步时间（只读）。",
    annotations: READ_ONLY_ANNOTATIONS,
    inputSchema: {
      type: "object",
      properties: {
        ignoreOptionalTracks: {
          type: "boolean",
          description: "是否忽略 Off Vocal / カラオケ / Drama 轨后再判定完整度（默认 true）",
          default: true,
        },
        includeVideo: {
          type: "boolean",
          description: "是否包含 Blu-ray / DVD 影像盘（默认 false，仅统计 CD 与 Digital）",
          default: false,
        },
      },
    },
  },
  {
    name: "list_missing_releases",
    description:
      "查询官方 Discography 发行物列表及收录状态。默认返回待补齐（缺失、仅有流媒体他版、部分缺失）的音乐发行物，支持按品牌、年份、状态、关键词筛选。",
    annotations: READ_ONLY_ANNOTATIONS,
    inputSchema: {
      type: "object",
      properties: {
        brand: {
          type: "string",
          enum: [
            "all",
            "765pro",
            "dearly_stars",
            "cinderella_girls",
            "million_live",
            "sidem",
            "shiny_colors",
            "gakuen",
            "va_liv",
            "cross_brand",
          ],
          default: "all",
        },
        status: {
          type: "string",
          enum: ["actionable", "missing", "missing_with_alt", "partial", "uploaded", "complete", "upcoming", "all"],
          description: "默认 actionable（缺失 + 缺本盘有流媒体他版 + 部分缺失）",
          default: "actionable",
        },
        year: { type: "string", description: "按年份过滤，如 '2026'" },
        q: { type: "string", description: "关键词（匹配专辑名、品番、曲名、艺人）" },
        ignoreOptionalTracks: { type: "boolean", default: true },
        includeVideo: { type: "boolean", default: false },
        page: { type: "integer", minimum: 1, default: 1 },
        pageSize: { type: "integer", minimum: 1, maximum: 100, default: 25 },
      },
    },
  },
  {
    name: "list_recent_updates",
    description:
      "获取官网 Discography 最近新增或内容变更（曲目表更新、封面/发售日更新）的发行物列表及其当前站内收录状态。",
    annotations: READ_ONLY_ANNOTATIONS,
    inputSchema: {
      type: "object",
      properties: {
        brand: { type: "string", default: "all" },
        limit: { type: "integer", minimum: 1, maximum: 100, default: 30 },
        ignoreOptionalTracks: { type: "boolean", default: true },
      },
    },
  },
  {
    name: "get_release_detail",
    description:
      "查看指定官方发行物（slug，如品番 LACM-14781 或官方 ID gakuen-k6kl0pasb0）的完整曲目列表、逐曲目本盘收录状态、站内严格同曲目的流媒体/他盘关联版本，以及推荐上传目录和上传 API 参数。",
    annotations: READ_ONLY_ANNOTATIONS,
    inputSchema: {
      type: "object",
      required: ["slug"],
      properties: {
        slug: { type: "string", description: "官方发行物永久标识（品番或官方 ID，如 LACM-14781、gakuen-k6kl0pasb0）" },
        ignoreOptionalTracks: { type: "boolean", default: true },
      },
    },
  },
  {
    name: "match_local_inventory",
    description:
      "干跑比对（Dry-run）：接收贡献者本机扫描得到的纯文本专辑/目录/曲目清单（无需传音频二进制），返回每项对应的官方发行物、当前站内是否已完整（防覆盖）、缺失曲目列表与推荐上传路径。",
    annotations: READ_ONLY_ANNOTATIONS,
    inputSchema: {
      type: "object",
      required: ["items"],
      properties: {
        ignoreOptionalTracks: { type: "boolean", default: true },
        items: {
          type: "array",
          maxItems: 100,
          description: "本机音频专辑清单（仅传文本元数据）",
          items: {
            type: "object",
            properties: {
              album: { type: "string", description: "音频 Album 标签" },
              folder: { type: "string", description: "所在文件夹名" },
              catalogNumber: { type: "string", description: "品番（如有）" },
              tracks: {
                type: "array",
                items: { type: "string" },
                description: "该专辑内音轨标题或文件名列表",
              },
            },
          },
        },
      },
    },
  },
  {
    name: "list_unmatched_library_albums",
    description:
      "列出当前 Navidrome 曲库中尚未匹配到官方 Discography 的本地专辑（流媒体单曲、LIVE/改编盘、或需治理元数据的专辑），供 Agent 巡检与元数据清理使用。",
    annotations: READ_ONLY_ANNOTATIONS,
    inputSchema: {
      type: "object",
      properties: {
        brand: { type: "string", default: "all" },
        category: {
          type: "string",
          enum: [
            "all",
            "regular_unmatched",
            "solo_or_venue",
            "bd_or_bonus",
            "spinoff_radio_ost",
            "streaming_single",
            "live_or_arrange",
          ],
          default: "all",
        },
        limit: { type: "integer", minimum: 1, maximum: 200, default: 50 },
      },
    },
  },
] as const

const SummaryArgsSchema = z.object({
  ignoreOptionalTracks: z.boolean().optional().default(true),
  includeVideo: z.boolean().optional().default(false),
})

const ListMissingArgsSchema = z.object({
  brand: z.string().optional().default("all"),
  status: z.string().optional().default("actionable"),
  year: z.string().optional(),
  q: z.string().optional(),
  ignoreOptionalTracks: z.boolean().optional().default(true),
  includeVideo: z.boolean().optional().default(false),
  page: z.number().int().min(1).optional().default(1),
  pageSize: z.number().int().min(1).max(100).optional().default(25),
})

const RecentArgsSchema = z.object({
  brand: z.string().optional().default("all"),
  limit: z.number().int().min(1).max(100).optional().default(30),
  ignoreOptionalTracks: z.boolean().optional().default(true),
})

const DetailArgsSchema = z.object({
  slug: z.string().trim().min(1),
  ignoreOptionalTracks: z.boolean().optional().default(true),
})

const MatchInventoryArgsSchema = z.object({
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

const UnmatchedArgsSchema = z.object({
  brand: z.string().optional().default("all"),
  category: z
    .enum([
      "all",
      "regular_unmatched",
      "solo_or_venue",
      "bd_or_bonus",
      "spinoff_radio_ost",
      "streaming_single",
      "live_or_arrange",
    ])
    .optional()
    .default("all"),
  limit: z.number().int().min(1).max(200).optional().default(50),
})

function toolOk(data: unknown) {
  return {
    content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
    structuredContent: data,
  }
}

function toolErr(message: string) {
  return {
    isError: true,
    content: [{ type: "text", text: message }],
  }
}

function executeTool(name: string, rawArgs: Record<string, unknown>, origin: string) {
  switch (name) {
    case "get_library_summary": {
      const parsed = SummaryArgsSchema.safeParse(rawArgs)
      if (!parsed.success) return toolErr(`Invalid arguments: ${parsed.error.message}`)
      return toolOk(getLibrarySummary(parsed.data))
    }

    case "list_missing_releases": {
      const parsed = ListMissingArgsSchema.safeParse(rawArgs)
      if (!parsed.success) return toolErr(`Invalid arguments: ${parsed.error.message}`)
      const res = listReleases({
        brand: parsed.data.brand,
        status: parsed.data.status,
        year: parsed.data.year,
        q: parsed.data.q,
        ignoreOptionalTracks: parsed.data.ignoreOptionalTracks,
        includeVideo: parsed.data.includeVideo,
        page: parsed.data.page,
        pageSize: parsed.data.pageSize,
      })
      return toolOk({
        total: res.total,
        page: res.page,
        pageSize: res.pageSize,
        uploadApi: `${origin}/api/files/upload`,
        items: res.items.map((r) => ({
          slug: r.slug,
          url: `${origin}/discography/${encodeURIComponent(r.slug)}`,
          brand: r.brand,
          title: r.title,
          mediaType: r.mediaType,
          releaseDate: r.releaseDate,
          catalogNumbers: r.catalogNumbers,
          status: r.status,
          matchedTracks: r.matchedTracks,
          countedTracks: r.countedTracks,
          relatedAltTracks: r.relatedAltTracks,
          recommendedUploadFolder: r.recommendedUploadFolder,
        })),
      })
    }

    case "list_recent_updates": {
      const parsed = RecentArgsSchema.safeParse(rawArgs)
      if (!parsed.success) return toolErr(`Invalid arguments: ${parsed.error.message}`)
      const items = getRecentUpdates(parsed.data)
      return toolOk({
        total: items.length,
        items: items.map((u) => ({
          changeType: u.changeType,
          summary: u.summary,
          detectedAt: u.detectedAt,
          slug: u.releaseSlug,
          url: `${origin}/discography/${encodeURIComponent(u.releaseSlug)}`,
          brand: u.release.brand,
          title: u.release.title,
          releaseDate: u.release.releaseDate,
          catalogNumbers: u.release.catalogNumbers,
          status: u.release.status,
          recommendedUploadFolder: u.release.recommendedUploadFolder,
        })),
      })
    }

    case "get_release_detail": {
      const parsed = DetailArgsSchema.safeParse(rawArgs)
      if (!parsed.success) return toolErr(`Invalid arguments: ${parsed.error.message}`)
      const detail = getReleaseDetail(parsed.data.slug, parsed.data.ignoreOptionalTracks)
      if (!detail) return toolErr(`Release ${parsed.data.slug} not found`)
      return toolOk({
        ...detail,
        permalink: `${origin}/discography/${encodeURIComponent(detail.slug)}`,
        uploadInstructions: {
          endpoint: `${origin}/api/files/upload`,
          method: "POST",
          authHeader: "Authorization: Bearer <UPLOAD_AUTH_TOKEN>",
          acceptedFormats: [".m4a", ".mp3"],
          recommendedTranscode:
            "ffmpeg -i input.flac -c:a aac -b:a 256k -map 0 -c:v copy -movflags use_metadata_tags output.m4a",
          formFields: {
            file: "<audio file (.m4a or .mp3)>",
            folder: detail.recommendedUploadFolder,
            releaseSlug: detail.slug,
          },
          recommendedMetadataTags: {
            album: cleanOfficialAlbumTitleForTag(detail.title),
            date: detail.releaseDate || undefined,
            catalogNumber: detail.catalogNumbers[0] || undefined,
          },
        },
      })
    }

    case "match_local_inventory": {
      const parsed = MatchInventoryArgsSchema.safeParse(rawArgs)
      if (!parsed.success) return toolErr(`Invalid arguments: ${parsed.error.message}`)
      const results = matchLocalInventory(parsed.data.items, parsed.data.ignoreOptionalTracks)
      return toolOk({
        total: results.length,
        uploadInstructions: {
          endpoint: `${origin}/api/files/upload`,
          method: "POST",
          authHeader: "Authorization: Bearer <UPLOAD_AUTH_TOKEN>",
          note: "Only upload items with action='upload_missing_release' or 'upload_partial_tracks'. Convert lossless audio locally to 256k AAC .m4a before uploading.",
        },
        results,
      })
    }

    case "list_unmatched_library_albums": {
      const parsed = UnmatchedArgsSchema.safeParse(rawArgs)
      if (!parsed.success) return toolErr(`Invalid arguments: ${parsed.error.message}`)
      return toolOk(listUnmatchedLibraryAlbums(parsed.data))
    }

    default:
      return toolErr(`Unknown tool: ${name}`)
  }
}

export function handleMcpJsonRpc(req: JsonRpcRequest, origin: string): JsonRpcResponse | null {
  const id = req.id ?? null

  // Notifications have no id and expect no JSON-RPC response body
  if (req.method.startsWith("notifications/")) {
    return null
  }

  switch (req.method) {
    case "initialize": {
      const requestedVersion =
        typeof req.params?.protocolVersion === "string" ? req.params.protocolVersion : DEFAULT_PROTOCOL_VERSION
      const protocolVersion = SUPPORTED_VERSIONS.has(requestedVersion)
        ? requestedVersion
        : DEFAULT_PROTOCOL_VERSION
      return {
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion,
          capabilities: {
            tools: { listChanged: false },
          },
          serverInfo: {
            name: "imas-discography-mcp",
            version: "1.0.0",
          },
          instructions:
            "Read-only MCP server for THE iDOLM@STER private Navidrome library & official Discography coverage. Use these tools to discover missing releases, recent official updates, and match local files. All write/upload operations go through POST /api/files/upload with Bearer upload token.",
        },
      }
    }

    case "ping":
      return { jsonrpc: "2.0", id, result: {} }

    case "tools/list":
      return { jsonrpc: "2.0", id, result: { tools: MCP_TOOLS } }

    case "resources/list":
      return { jsonrpc: "2.0", id, result: { resources: [] } }

    case "prompts/list":
      return { jsonrpc: "2.0", id, result: { prompts: [] } }

    case "tools/call": {
      const name = typeof req.params?.name === "string" ? req.params.name : ""
      const args =
        req.params?.arguments && typeof req.params.arguments === "object"
          ? (req.params.arguments as Record<string, unknown>)
          : {}
      if (!name) {
        return {
          jsonrpc: "2.0",
          id,
          error: { code: -32602, message: "Missing tool name" },
        }
      }
      return {
        jsonrpc: "2.0",
        id,
        result: executeTool(name, args, origin),
      }
    }

    default:
      return {
        jsonrpc: "2.0",
        id,
        error: { code: -32601, message: `Method not found: ${req.method}` },
      }
  }
}
