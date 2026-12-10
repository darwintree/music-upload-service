import fs from "fs"
import path from "path"
import { createRequire } from "module"
import { env } from "@/lib/env"

export interface SqliteStatementLike {
  all(...params: unknown[]): Array<Record<string, unknown>>
  get(...params: unknown[]): Record<string, unknown> | undefined
  run(...params: unknown[]): { changes: number; lastInsertRowid: number | bigint }
}

export interface SqliteDatabaseLike {
  prepare(sql: string): SqliteStatementLike
  exec(sql: string): void
  close(): void
}

type DatabaseSyncCtor = new (
  location: string,
  options?: { readOnly?: boolean; open?: boolean },
) => SqliteDatabaseLike

let cachedCtor: DatabaseSyncCtor | null = null

function getDatabaseSyncCtor(): DatabaseSyncCtor {
  if (cachedCtor) return cachedCtor
  const req = createRequire(import.meta.url)
  const mod = req("node:sqlite") as { DatabaseSync: DatabaseSyncCtor }
  cachedCtor = mod.DatabaseSync
  return cachedCtor
}

export function resolvePathFromCwd(p: string): string {
  return path.isAbsolute(p) ? p : path.resolve(process.cwd(), p)
}

export function getCatalogDbPath(): string {
  return resolvePathFromCwd(env.get("DISCOGRAPHY_DB_PATH"))
}

export function getNavidromeDbPath(): string {
  return resolvePathFromCwd(env.get("NAVIDROME_DB_PATH"))
}

export function getNavidromeSnapshotPath(): string | null {
  const raw = env.get("NAVIDROME_SNAPSHOT_PATH")
  return raw ? resolvePathFromCwd(raw) : null
}

export function getFileFingerprint(filePath: string): string {
  let fp = "missing"
  try {
    const st = fs.statSync(filePath)
    fp = `${st.size}:${Math.floor(st.mtimeMs)}`
  } catch {
    return "missing"
  }
  // Include WAL mtime/size when present (Navidrome & catalog.db both use WAL mode)
  try {
    const wal = fs.statSync(`${filePath}-wal`)
    fp += `|wal:${wal.size}:${Math.floor(wal.mtimeMs)}`
  } catch {
    // no wal
  }
  return fp
}

export function openSqliteReadOnly(filePath: string): SqliteDatabaseLike | null {
  if (!fs.existsSync(filePath)) return null
  const DatabaseSync = getDatabaseSyncCtor()
  const db = new DatabaseSync(filePath, { readOnly: true })
  try {
    db.exec("PRAGMA busy_timeout=3000;")
  } catch {
    // ignore if unsupported
  }
  return db
}

/**
 * Lightweight content version probe for Navidrome's SQLite DB.
 *
 * Unlike file/WAL mtime fingerprinting, this ignores non-library writes
 * (playback history, scrobbles, play queues, playlists) and mid-scan WAL
 * churn, changing only when library scan metadata or album/track tables
 * actually update. Returns null on transient read errors so callers can
 * retain the existing snapshot safely.
 */
export function getNavidromeDataVersion(filePath: string): string | null {
  if (!fs.existsSync(filePath)) return "missing"
  let db: SqliteDatabaseLike | null = null
  try {
    db = openSqliteReadOnly(filePath)
    if (!db) return "missing"

    // Navidrome >= 0.55 multi-library schema: `library` updates once per finished scan,
    // staying stable during playback writes and mid-scan WAL churn.
    try {
      const rows = db
        .prepare(
          `SELECT id, last_scan_at, updated_at, total_songs, total_albums, total_files, total_missing_files
           FROM library
           ORDER BY id ASC`,
        )
        .all()
      if (rows.length > 0) {
        const parts = rows.map((r) =>
          [
            r.id ?? "",
            r.last_scan_at ?? "",
            r.updated_at ?? "",
            r.total_songs ?? 0,
            r.total_albums ?? 0,
            r.total_files ?? 0,
            r.total_missing_files ?? 0,
          ].join(":"),
        )
        return `lib:${parts.join(";")}`
      }
    } catch {
      // Fallback for older Navidrome schemas without `library` table
    }

    const albumRow = db
      .prepare("SELECT COUNT(*) AS cnt, COALESCE(MAX(updated_at), '') AS max_u FROM album")
      .get() as { cnt?: number; max_u?: string } | undefined
    const trackRow = db
      .prepare("SELECT COUNT(*) AS cnt, COALESCE(MAX(updated_at), '') AS max_u FROM media_file")
      .get() as { cnt?: number; max_u?: string } | undefined

    return `legacy:${Number(albumRow?.cnt || 0)}:${String(albumRow?.max_u || "")}|${Number(trackRow?.cnt || 0)}:${String(trackRow?.max_u || "")}`
  } catch (err) {
    console.warn("Navidrome version probe skipped due to transient read error:", err)
    return null
  } finally {
    try {
      db?.close()
    } catch {
      // ignore close error
    }
  }
}

export function openSqliteReadWrite(filePath: string): SqliteDatabaseLike {
  fs.mkdirSync(path.dirname(filePath), { recursive: true })
  const DatabaseSync = getDatabaseSyncCtor()
  const db = new DatabaseSync(filePath)
  db.exec(`
    PRAGMA journal_mode=WAL;
    PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS release_bindings (
      release_id INTEGER PRIMARY KEY,
      navidrome_album_id TEXT,
      upload_folder TEXT,
      status TEXT NOT NULL DEFAULT 'uploaded',
      note TEXT,
      updated_at TEXT NOT NULL
    );
  `)
  return db
}
