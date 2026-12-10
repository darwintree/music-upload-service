"use client"

import { useState, useEffect, useCallback } from "react"

const AUTH_STORAGE_KEY = "music-upload-token"
const AUTH_CHANGE_EVENT = "music-upload-auth-change"

export function useAuth() {
  const [token, setToken] = useState<string | null>(null)
  const [isAuthenticated, setIsAuthenticated] = useState(false)
  const [isLoading, setIsLoading] = useState(true)

  const syncFromStorage = useCallback(() => {
    const savedToken = localStorage.getItem(AUTH_STORAGE_KEY)
    if (savedToken) {
      setToken(savedToken)
      setIsAuthenticated(true)
    } else {
      setToken(null)
      setIsAuthenticated(false)
    }
    setIsLoading(false)
  }, [])

  useEffect(() => {
    syncFromStorage()
    const handler = () => syncFromStorage()
    window.addEventListener(AUTH_CHANGE_EVENT, handler)
    window.addEventListener("storage", handler)
    return () => {
      window.removeEventListener(AUTH_CHANGE_EVENT, handler)
      window.removeEventListener("storage", handler)
    }
  }, [syncFromStorage])

  const login = useCallback((newToken: string) => {
    localStorage.setItem(AUTH_STORAGE_KEY, newToken)
    setToken(newToken)
    setIsAuthenticated(true)
    window.dispatchEvent(new Event(AUTH_CHANGE_EVENT))
  }, [])

  const logout = useCallback(() => {
    localStorage.removeItem(AUTH_STORAGE_KEY)
    setToken(null)
    setIsAuthenticated(false)
    window.dispatchEvent(new Event(AUTH_CHANGE_EVENT))
  }, [])

  const getAuthHeaders = useCallback(() => {
    const currentToken = localStorage.getItem(AUTH_STORAGE_KEY)
    if (!currentToken) throw new Error("No token found")
    return {
      Authorization: `Bearer ${currentToken}`,
    }
  }, [])

  return {
    token,
    isAuthenticated,
    isLoading,
    login,
    logout,
    getAuthHeaders,
  }
}
