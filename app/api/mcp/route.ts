import { NextRequest, NextResponse } from "next/server"
import { handleMcpJsonRpc, MCP_TOOLS, type JsonRpcRequest } from "@/lib/mcp/server"

export const dynamic = "force-dynamic"

function getCorsHeaders(): Record<string, string> {
  return {
    "Access-Control-Allow-Origin": process.env.MCP_CORS_ORIGIN || "*",
    "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Accept, Mcp-Session-Id, MCP-Protocol-Version",
  }
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: getCorsHeaders() })
}

export async function GET(request: NextRequest) {
  const origin = request.nextUrl.origin
  return NextResponse.json(
    {
      name: "imas-discography-mcp",
      version: "1.0.0",
      transport: "streamable-http",
      readOnly: true,
      authRequired: false,
      endpoint: `${origin}/api/mcp`,
      uploadEndpoint: `${origin}/api/files/upload`,
      tools: MCP_TOOLS.map((t) => ({ name: t.name, description: t.description })),
    },
    { headers: getCorsHeaders() },
  )
}

export async function DELETE() {
  // Stateless server: session teardown is a clean no-op
  return new NextResponse(null, { status: 204, headers: getCorsHeaders() })
}

export async function POST(request: NextRequest) {
  const origin = request.nextUrl.origin
  const corsHeaders = getCorsHeaders()

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json(
      {
        jsonrpc: "2.0",
        id: null,
        error: { code: -32700, message: "Parse error: invalid JSON" },
      },
      { status: 400, headers: corsHeaders },
    )
  }

  try {
    if (Array.isArray(body)) {
      if (body.length === 0) {
        return NextResponse.json(
          {
            jsonrpc: "2.0",
            id: null,
            error: { code: -32600, message: "Invalid Request: empty batch" },
          },
          { status: 400, headers: corsHeaders },
        )
      }
      const responses = body
        .map((item) => {
          if (!item || typeof item !== "object" || typeof (item as JsonRpcRequest).method !== "string") {
            return {
              jsonrpc: "2.0" as const,
              id: null,
              error: { code: -32600, message: "Invalid Request" },
            }
          }
          return handleMcpJsonRpc(item as JsonRpcRequest, origin)
        })
        .filter((res) => res !== null)
      if (responses.length === 0) {
        return new NextResponse(null, { status: 202, headers: corsHeaders })
      }
      return NextResponse.json(responses, { headers: corsHeaders })
    }

    if (!body || typeof body !== "object" || typeof (body as JsonRpcRequest).method !== "string") {
      return NextResponse.json(
        {
          jsonrpc: "2.0",
          id: null,
          error: { code: -32600, message: "Invalid Request" },
        },
        { status: 400, headers: corsHeaders },
      )
    }

    const res = handleMcpJsonRpc(body as JsonRpcRequest, origin)
    if (res === null) {
      return new NextResponse(null, { status: 202, headers: corsHeaders })
    }
    return NextResponse.json(res, { headers: corsHeaders })
  } catch (error) {
    console.error("MCP request failed:", error)
    return NextResponse.json(
      {
        jsonrpc: "2.0",
        id: null,
        error: { code: -32603, message: "Internal error" },
      },
      { status: 500, headers: corsHeaders },
    )
  }
}
