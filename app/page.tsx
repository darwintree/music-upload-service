"use client"

import { Suspense, useState, useEffect, useRef } from "react"
import { useSearchParams, useRouter } from "next/navigation"
import { useAuth } from "@/hooks/use-auth"
import { LoginForm } from "@/components/auth/login-form"
import { Header, type ActiveNavTab } from "@/components/layout/header"
import { FileManager } from "@/components/file-manager/file-manager"
import { DiscographyDashboard } from "@/components/discography/discography-dashboard"
import { RecentUpdatesView } from "@/components/discography/recent-updates-view"
import { UnmatchedLibraryView } from "@/components/discography/unmatched-library-view"
import { AgentGuideView } from "@/components/discography/agent-guide-view"
import { replaceUrlQuery } from "@/lib/url-state"

function isValidTab(v: string | null): v is ActiveNavTab {
  return v === "discography" || v === "recent" || v === "unmatched" || v === "files" || v === "agent"
}

function HomeContent() {
  const searchParams = useSearchParams()
  const router = useRouter()
  const tabParam = searchParams.get("tab")
  const activeTab: ActiveNavTab = isValidTab(tabParam) ? tabParam : "discography"
  const folderParam = searchParams.get("folder")
  const [selectedFolder, setSelectedFolder] = useState<string>(
    activeTab === "files" && folderParam ? folderParam : "/",
  )
  const tabUrlsRef = useRef<Partial<Record<ActiveNavTab, string>>>({})
  const { isAuthenticated, isLoading, login } = useAuth()

  // 同步当前 tab 的最新 URL，便于同会话内切换 Tab 后切回时保留筛选状态
  useEffect(() => {
    if (typeof window === "undefined") return
    tabUrlsRef.current[activeTab] = `${window.location.pathname}${window.location.search}`
  }, [activeTab, searchParams])

  // 当通过浏览器前进/后退切到文件管理页时同步 folder 参数
  useEffect(() => {
    if (activeTab === "files") {
      const nextFolder = folderParam || "/"
      setSelectedFolder((prev) => (prev === nextFolder ? prev : nextFolder))
    }
  }, [activeTab, folderParam])

  const handleFolderSelect = (folder: string) => {
    setSelectedFolder(folder)
    if (activeTab === "files") {
      replaceUrlQuery({
        tab: "files",
        folder: folder && folder !== "/" ? folder : null,
      })
    }
  }

  const handleTabChange = (nextTab: ActiveNavTab) => {
    if (nextTab === activeTab) return
    if (typeof window !== "undefined") {
      tabUrlsRef.current[activeTab] = `${window.location.pathname}${window.location.search}`
    }
    const saved = tabUrlsRef.current[nextTab]
    const defaultUrl = nextTab === "discography" ? "/" : `/?tab=${nextTab}`
    router.push(saved || defaultUrl, { scroll: false })
  }

  const renderFilesTab = () => {
    if (isLoading) {
      return <div className="py-16 text-center text-sm text-muted-foreground">加载中...</div>
    }
    if (!isAuthenticated) {
      return (
        <div className="max-w-md mx-auto py-8">
          <LoginForm onLogin={login} />
        </div>
      )
    }
    return <FileManager selectedFolder={selectedFolder} onFolderSelect={handleFolderSelect} />
  }

  return (
    <div className="min-h-screen bg-background">
      <Header activeTab={activeTab} onTabChange={handleTabChange} />

      <main className="container mx-auto px-4 py-6">
        {activeTab === "discography" && <DiscographyDashboard />}
        {activeTab === "recent" && <RecentUpdatesView />}
        {activeTab === "unmatched" && <UnmatchedLibraryView />}
        {activeTab === "agent" && <AgentGuideView />}
        {activeTab === "files" && renderFilesTab()}
      </main>
    </div>
  )
}

export default function Page() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-background">
          <div className="text-center">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary mx-auto mb-4"></div>
            <p className="text-muted-foreground text-sm">加载中...</p>
          </div>
        </div>
      }
    >
      <HomeContent />
    </Suspense>
  )
}
