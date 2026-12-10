import crypto from "crypto"
import { env } from "@/lib/env"

export function validateToken(token: string): boolean {
  const validToken = env.get("AUTH_TOKEN")
  if (!token || !validToken) return false
  const a = Buffer.from(token)
  const b = Buffer.from(validToken)
  if (a.length !== b.length) return false
  return crypto.timingSafeEqual(a, b)
}

export function extractTokenFromHeader(authHeader: string | null): string {
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return ""
  }
  return authHeader.substring(7).trim()
}
