"use client"

import { useState } from "react"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import {
  Music,
  LogOut,
  Lock,
  Unlock,
  Disc3,
  Clock,
  FolderSearch,
  FolderOpen,
  Bot,
  X,
} from "lucide-react"
import { useAuth } from "@/hooks/use-auth"
import { TokenUnlockForm } from "@/components/auth/token-unlock-form"

export type ActiveNavTab = "discography" | "recent" | "unmatched" | "files" | "agent"

interface HeaderProps {
  activeTab?: ActiveNavTab
  onTabChange?: (tab: ActiveNavTab) => void
}

export function Header({ activeTab, onTabChange }: HeaderProps) {
  const { isAuthenticated, login, logout } = useAuth()
  const [showAuthModal, setShowAuthModal] = useState(false)

  const navItems: Array<{ id: ActiveNavTab; label: string; icon: React.ReactNode; href: string }> = [
    { id: "discography", label: "Discography 总览", icon: <Disc3 className="h-4 w-4" />, href: "/?tab=discography" },
    { id: "recent", label: "最近更新", icon: <Clock className="h-4 w-4" />, href: "/?tab=recent" },
    { id: "unmatched", label: "未匹配", icon: <FolderSearch className="h-4 w-4" />, href: "/?tab=unmatched" },
    { id: "files", label: "文件管理", icon: <FolderOpen className="h-4 w-4" />, href: "/?tab=files" },
    { id: "agent", label: "Agent / MCP", icon: <Bot className="h-4 w-4" />, href: "/?tab=agent" },
  ]

  return (
    <>
      <header className="sticky top-0 z-30 border-b bg-white/95 dark:bg-slate-950/95 backdrop-blur-sm">
        <div className="container mx-auto px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Link
              href="/"
              onClick={(e) => {
                if (onTabChange) {
                  e.preventDefault()
                  onTabChange("discography")
                }
              }}
              className="flex items-center gap-3 hover:opacity-90 transition-opacity"
            >
              <div className="p-2 bg-primary/10 rounded-lg">
                <Music className="h-5 w-5 text-primary" />
              </div>
              <div>
                <h1 className="text-base sm:text-lg font-bold text-foreground leading-tight">
                  IM@S 曲库总览与上传服务
                </h1>
                <p className="text-xs text-muted-foreground hidden sm:block">
                  官方 Discography 联动 · Navidrome 缺口追踪 · 只读 MCP
                </p>
              </div>
            </Link>

            <nav className="flex items-center gap-1 overflow-x-auto">
              {navItems.map((item) => {
                const isActive = activeTab === item.id
                if (onTabChange) {
                  return (
                    <Button
                      key={item.id}
                      variant={isActive ? "default" : "ghost"}
                      size="sm"
                      onClick={() => onTabChange(item.id)}
                      className="gap-1.5 shrink-0"
                    >
                      {item.icon}
                      <span>{item.label}</span>
                    </Button>
                  )
                }
                return (
                  <Button
                    key={item.id}
                    asChild
                    variant={isActive ? "default" : "ghost"}
                    size="sm"
                    className="gap-1.5 shrink-0"
                  >
                    <Link href={item.href}>
                      {item.icon}
                      <span>{item.label}</span>
                    </Link>
                  </Button>
                )
              })}
            </nav>

            <div className="flex items-center gap-2">
              {isAuthenticated ? (
                <>
                  <Badge variant="secondary" className="gap-1 font-normal text-emerald-700 dark:text-emerald-300">
                    <Unlock className="h-3 w-3" />
                    上传已解锁
                  </Badge>
                  <Button variant="outline" size="sm" onClick={logout} className="gap-1.5">
                    <LogOut className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">退出</span>
                  </Button>
                </>
              ) : (
                <Button variant="outline" size="sm" onClick={() => setShowAuthModal(true)} className="gap-1.5">
                  <Lock className="h-3.5 w-3.5" />
                  <span>解锁上传</span>
                </Button>
              )}
            </div>
          </div>
        </div>
      </header>

      {showAuthModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowAuthModal(false)
          }}
        >
          <div className="bg-card text-card-foreground border rounded-xl shadow-xl w-full max-w-md p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 font-semibold">
                <Lock className="h-4 w-4 text-primary" />
                <span>解锁文件管理与上传权限</span>
              </div>
              <Button variant="ghost" size="sm" onClick={() => setShowAuthModal(false)}>
                <X className="h-4 w-4" />
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              浏览 Discography、查缺口与连接只读 MCP 均无需令牌；仅上传音频与管理文件夹需要认证令牌。
            </p>
            <TokenUnlockForm
              inputId="header-unlock-token"
              onSuccess={(token) => {
                login(token)
                setShowAuthModal(false)
              }}
              onCancel={() => setShowAuthModal(false)}
            />
          </div>
        </div>
      )}
    </>
  )
}
