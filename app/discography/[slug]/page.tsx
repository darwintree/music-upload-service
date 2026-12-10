import { Suspense } from "react"
import { Header } from "@/components/layout/header"
import { ReleaseDetailView } from "@/components/discography/release-detail-view"

export default async function ReleaseDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  const { slug } = await params
  const cleanSlug = decodeURIComponent(slug || "").trim()

  return (
    <div className="min-h-screen bg-background">
      <Header activeTab="discography" />
      <main className="container mx-auto px-4 py-6">
        {cleanSlug ? (
          <Suspense fallback={<div className="py-20 text-center text-sm text-muted-foreground">加载专辑详情中...</div>}>
            <ReleaseDetailView releaseSlug={cleanSlug} />
          </Suspense>
        ) : (
          <div className="py-20 text-center text-sm text-muted-foreground">无效的发行物标识</div>
        )}
      </main>
    </div>
  )
}
