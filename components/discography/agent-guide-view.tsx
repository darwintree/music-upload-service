"use client"

import { useState, useEffect } from "react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Bot, Check, Copy, Terminal, ShieldCheck, Upload } from "lucide-react"

function CopyBlock({ label, content }: { label: string; content: string }) {
  const [copied, setCopied] = useState(false)
  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(content)
      setCopied(true)
      setTimeout(() => setCopied(false), 1800)
    } catch {
      // ignore clipboard errors
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <span className="text-sm font-medium">{label}</span>
        <Button variant="outline" size="sm" onClick={handleCopy} className="gap-1.5 h-7 text-xs">
          {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
          {copied ? "已复制" : "复制"}
        </Button>
      </div>
      <pre className="rounded-lg border bg-muted/50 p-3 text-xs overflow-x-auto font-mono leading-relaxed whitespace-pre-wrap">
        {content}
      </pre>
    </div>
  )
}

export function AgentGuideView() {
  const [origin, setOrigin] = useState("https://your-music-upload-site")

  useEffect(() => {
    if (typeof window !== "undefined") {
      setOrigin(window.location.origin)
    }
  }, [])

  const mcpUrl = `${origin}/api/mcp`
  const uploadUrl = `${origin}/api/files/upload`

  const mcpConfigJson = JSON.stringify(
    {
      mcpServers: {
        "imas-discography": {
          type: "http",
          url: mcpUrl,
        },
      },
    },
    null,
    2,
  )

  const promptTemplate = `请通过已连接的 imas-discography MCP 工具帮我排查并补齐私有偶像大师曲库：
1. 先扫描我本地目录 <替换为你的本地音乐目录> 下的专辑与曲目（仅提取纯文本目录名、文件名或音频标签，不要读取二进制内容）。
2. 调用 match_local_inventory 工具做干跑对比，只筛选 action 为 upload_missing_release 或 upload_partial_tracks 的条目（绝对不要重复覆盖 already_complete 的专辑）。
3. 先给我展示待上传清单（包含官方专辑名、缺失曲目、推荐目录），等我确认后再执行：
   - 若本地为 FLAC/WAV 等无损格式，先在本机用 ffmpeg 转码为 256k AAC (.m4a)，并按需补齐官方 album/date/CATALOGNUMBER 标签；
   - 调用 POST ${uploadUrl}（Header 带 Authorization: Bearer <我的上传TOKEN>，表单字段 file、folder、releaseSlug）逐个上传。`

  const curlExample = `curl -X POST "${uploadUrl}" \\
  -H "Authorization: Bearer <YOUR_AUTH_TOKEN>" \\
  -F "file=@./01-track.m4a" \\
  -F "folder=/gakuen/初星学園 Duet Song Collection「ときめきエモーション」" \\
  -F "releaseSlug=ASNE-0014"`

  const tools = [
    { name: "get_library_summary", desc: "获取全系列及各品牌收录率、缺失数与最后同步时间" },
    { name: "list_missing_releases", desc: "按品牌、状态、年份、关键词查询待补齐/缺失官方发行物" },
    { name: "list_recent_updates", desc: "查询官网 Discography 最近新增或变更的条目及站内收录状态" },
    { name: "get_release_detail", desc: "查单张发行物完整曲目表、本盘状态、同曲流媒体关联与推荐上传目录" },
    { name: "match_local_inventory", desc: "接收本机纯文本专辑/曲目清单做干跑匹配，返回缺口计划与防覆盖提示" },
    { name: "list_unmatched_library_albums", desc: "列出 Navidrome 中尚未匹配官方目录的本地专辑，便于巡检与元数据整理" },
  ]

  return (
    <div className="space-y-6 max-w-4xl mx-auto">
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Bot className="h-5 w-5 text-primary" />
              <CardTitle>面向 AI Agent 的只读 MCP Server</CardTitle>
            </div>
            <div className="flex items-center gap-2">
              <Badge variant="secondary" className="gap-1">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                纯只读 · 免 Token
              </Badge>
              <Badge variant="outline">Streamable HTTP</Badge>
            </div>
          </div>
          <CardDescription>
            读写分离架构：任何支持 MCP 的 Agent（Claude Code、Cursor、Codex、Antigravity 等）可直接免鉴权接入只读 MCP 查缺口与干跑匹配；实际上传写入统一复用现有上传接口与 AUTH_TOKEN。
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <CopyBlock label="MCP Server 端点 URL（无需认证）" content={mcpUrl} />
          <CopyBlock label="MCP 客户端配置示例（JSON）" content={mcpConfigJson} />

          <div className="space-y-2">
            <h3 className="text-sm font-medium">内置只读工具列表</h3>
            <div className="grid gap-2 sm:grid-cols-2">
              {tools.map((t) => (
                <div key={t.name} className="rounded-lg border p-3 bg-background">
                  <code className="text-xs font-semibold text-primary">{t.name}</code>
                  <p className="text-xs text-muted-foreground mt-1">{t.desc}</p>
                </div>
              ))}
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <Terminal className="h-5 w-5 text-primary" />
            <CardTitle className="text-base">一键交给你的 Agent（Prompt 模板）</CardTitle>
          </div>
          <CardDescription>
            有本地资源的同好接入 MCP 后，直接复制下方提示词即可让 Agent 自动比对缺口并按规范转码上传。
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <CopyBlock label="Agent 补齐曲库 Prompt" content={promptTemplate} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <Upload className="h-5 w-5 text-primary" />
            <CardTitle className="text-base">写入接口（复用现有 Upload API）</CardTitle>
          </div>
          <CardDescription>
            只接受 <code>.m4a</code> / <code>.mp3</code>，需携带 <code>Authorization: Bearer &lt;AUTH_TOKEN&gt;</code>；附带可选 <code>releaseSlug</code>（品番或官方 ID，如 <code>LACM-14781</code>）可立即在总览页标记为「已上传待同步」。
          </CardDescription>
        </CardHeader>
        <CardContent>
          <CopyBlock label="curl 上传示例" content={curlExample} />
        </CardContent>
      </Card>
    </div>
  )
}
