# IM@S Discography & Music Upload Service

面向私有 Navidrome 偶像大师流媒体站的配套站点：
- **官方 Discography 权威目录**：聚合 7 大官方站点（Columbia 765PRO / 灰姑娘官方门户 / Lantis 百万・SideM・闪耀色彩 / 学园 ASOBINOTES / vα-liv），自动合并通常盤/初回限定盤，追踪官网增量「最近更新」。
- **Navidrome 只读联动**：直接只读查询 `/var/lib/navidrome/navidrome.db`，展示每张专辑的本盘曲目收录进度以及站内**严格同曲目**（流媒体先行 / 他盘同录音）关联版本。
- **一键上传（复用现有上传服务）**：公开只读查缺口，上传时验证 `AUTH_TOKEN`，复用现有 `FileUploadZone` / `ffmpeg.wasm` 256k AAC 转码与 `/api/files/upload`，可选转码写入官方元数据并即时记录「已上传待同步」。
- **公开只读 MCP Server（`/api/mcp`）**：面向 AI Agent 的免 Token Streamable HTTP MCP，支持查缺口、查最近更新、本地纯文本清单干跑匹配（防覆盖）、巡检未归类本地专辑。

---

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
NAVIDROME_DB_PATH=/var/lib/navidrome/navidrome.db
```

> 运行环境要求 Node.js >= 22.5（内置 `node:sqlite`，树莓派无需编译原生 SQLite 扩展）。

---

## 抓取与定时更新官方 Discography

```bash
# 安装 Python 依赖（树莓派推荐建 venv 或使用 uv）
pip install httpx beautifulsoup4 lxml

# 全量/增量同步到 ./data/catalog.db（首次建库后，后续运行自动记录官网最近更新日志）
python3 scraper/imas_discography_aggregator.py \
  --concurrency 8 \
  --delay 0.15 \
  --cache-dir .imas_cache \
  --sqlite ./data/catalog.db
```

可在树莓派 `crontab -e` 中配置每日定时增量同步（不带缓存以便检测官网页面变动）：

```cron
30 4 * * * cd /path/to/music-upload-service && /path/to/python3 scraper/imas_discography_aggregator.py --no-cache --concurrency 4 --delay 0.3 --sqlite ./data/catalog.db >> ./data/scraper.log 2>&1
```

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

```bash
# 只读预览 L1 补齐清单（仅补缺失的 CATALOGNUMBER 与 DATE）及 L2/L3 治理计划
python3 scraper/metadata_curator.py \
  --catalog-db ./data/catalog.db \
  --navidrome-db /var/lib/navidrome/navidrome.db \
  --music-root /path/to/music \
  --dry-run

# 确认无误后执行写入（需 pip install mutagen，写入前自动记录 JSONL 回滚日志）
python3 scraper/metadata_curator.py \
  --catalog-db ./data/catalog.db \
  --navidrome-db /var/lib/navidrome/navidrome.db \
  --music-root /path/to/music \
  --apply --backup-log ./data/curator_rollback.jsonl

# 如需还原
python3 scraper/metadata_curator.py --rollback ./data/curator_rollback.jsonl
```
