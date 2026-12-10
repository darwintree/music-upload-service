"use client"

const LAST_LIST_URL_KEY = "imas:last-list-url"

export function buildUrlWithParams(
  pathname: string,
  entries: Record<string, string | null | undefined>,
): string {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(entries)) {
    if (value != null && value !== "") {
      params.set(key, value)
    }
  }
  const qs = params.toString()
  return qs ? `${pathname}?${qs}` : pathname
}

export function replaceUrlQuery(entries: Record<string, string | null | undefined>): void {
  if (typeof window === "undefined") return
  const nextUrl = buildUrlWithParams(window.location.pathname, entries)
  const currentUrl = `${window.location.pathname}${window.location.search}`
  if (nextUrl !== currentUrl) {
    window.history.replaceState(window.history.state, "", nextUrl)
  }
}

export function rememberCurrentListUrl(): void {
  if (typeof window === "undefined") return
  try {
    sessionStorage.setItem(LAST_LIST_URL_KEY, `${window.location.pathname}${window.location.search}`)
  } catch {
    // ignore storage errors
  }
}

export function getLastListUrl(fallback = "/"): string {
  if (typeof window === "undefined") return fallback
  try {
    const saved = sessionStorage.getItem(LAST_LIST_URL_KEY)
    if (saved && saved.startsWith("/") && !saved.startsWith("//")) {
      return saved
    }
  } catch {
    // ignore
  }
  return fallback
}
