# IM@S Discography & Music Upload Service

面向私有 Navidrome 偶像大师流媒体站的配套站点：
- **官方 Discography 权威目录**：聚合 7 大官方站点（Columbia 765PRO / 灰姑娘官方门户 / Lantis 百万・SideM・闪耀色彩 / 学园 ASOBINOTES / vα-liv），自动合并通常盤/初回限定盤，追踪官网增量「最近更新」。
- **Navidrome 只读联动**：直接只读查询 `/path/to/navidrome.db`，展示每张专辑的本盘曲目收录进度以及站内**严格同曲目**（流媒体先行 / 他盘同录音）关联版本。
- **一键上传（复用现有上传服务）**：公开只读查缺口，上传时验证 `AUTH_TOKEN`，复用现有 `FileUploadZone` / `ffmpeg.wasm` 256k AAC 转码与 `/api/files/upload`，可选转码写入官方元数据并即时记录「已上传待同步」。
- **公开只读 MCP Server（`/api/mcp`）**：面向 AI Agent 的免 Token Streamable HTTP MCP，支持查缺口、查最近更新、本地纯文本清单干跑匹配（防覆盖）、巡检未归类本地专辑。

---

## 获取源码

官方目录 CSV 元数据、抓取和治理脚本由 Git 子模块 [imas-music-metadata](packages/imas-music-metadata/) 提供。

```bash
git clone --recursive https://github.com/darwintree/music-upload-service.git
cd music-upload-service
```

已有工作副本在首次安装或更新子模块版本后执行 `git submodule update --init --recursive`。

## 环境变量配置（`.env.local`）

参考 [.env.example](.env.example)：

```env
UPLOAD_DIR=/path/to/music/uploads
AUTH_TOKEN=your-secure-auth-token-here
NODE_ENV=production
MAX_FILE_SIZE_MB=100
NEXT_PUBLIC_MAX_FILE_SIZE_MB=500

# 官方 Discography SQLite 路径
DISCOGRAPHY_DB_PATH=./data/catalog.db

# Navidrome 只读数据库路径
NAVIDROME_DB_PATH=/path/to/navidrome.db
```

> 运行环境要求 Node.js >= 22.5（内置 `node:sqlite`，树莓派无需编译原生 SQLite 扩展）。

---

## 同步官方 Discography 元数据（消费上游仓库）

官方目录每周由上游仓库 [imas-music-metadata](https://github.com/imas-tools/imas-music-metadata) 自动抓取、清洗、合并 `overrides/` 并校验入库。本服务直接消费上游 CSV，原地 UPSERT 写入 `./data/catalog.db`（自动保留已有 `releases.id` 与 `release_bindings`），随后通过 SQLite WAL 与 `series_order.csv` 文件指纹自动与本地 `navidrome.db` 重新合并，无需重复抓取官网或重启进程：

```bash
# 导入当前子模块版本的元数据（仅需 Python 3 标准库，无需额外 pip 依赖）
pnpm sync:catalog

# 先拉取上游最新 main，再导入 ./data/catalog.db
pnpm sync:catalog:remote
```

可在树莓派 `crontab -e` 中配置每周定时同步（上游每周一 `03:00` 同步，树莓派每周一 `04:30` 拉取导入）：

```cron
30 4 * * 1 cd /path/to/music-upload-service && ./scripts/sync-catalog.sh --remote >> ./data/catalog-sync.log 2>&1
```

> 若需应急本地直抓官网，仍可手动运行 `packages/imas-music-metadata/scraper/imas_discography_aggregator.py --no-cache --sqlite ./data/catalog.db`（需安装 `httpx beautifulsoup4 lxml`）。

---

## 启动与构建

```bash
pnpm install
pnpm typecheck
pnpm build
pnpm start -p 4000 -H 0.0.0.0
```

---

## 只读 MCP Server 接入（`/api/mcp`）

无需认证令牌，Streamable HTTP 端点为 `http://<host>:4000/api/mcp`（或反代后的 HTTPS 域名）：

```json
{
  "mcpServers": {
    "imas-discography": {
      "type": "http",
      "url": "https://your-domain/api/mcp"
    }
  }
}
```

内置只读工具：`get_library_summary`、`list_missing_releases`、`list_recent_updates`、`get_release_detail`、`match_local_inventory`、`list_unmatched_library_albums`。所有上传写入统一走 `POST /api/files/upload`（携带 `Authorization: Bearer <AUTH_TOKEN>` 与可选 `releaseSlug`）。

---

## 存量元数据治理工具（可选）

清洗规则、标签写入与回滚说明见子模块的[元数据治理文档](packages/imas-music-metadata/docs/metadata-curation-rules.md)。相关脚本位于 [scraper](packages/imas-music-metadata/scraper/)。
