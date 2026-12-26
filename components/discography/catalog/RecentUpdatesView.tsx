'use client'

import type { OfficialRecentUpdateItem } from "@/lib/discography/catalog-core"
import type { NavigationAdapter, RecentUpdatesExtensions } from "./types"
import { BrandBadge, formatJpDate } from "./BrandBadge"

export interface RecentUpdatesViewProps<I extends OfficialRecentUpdateItem = OfficialRecentUpdateItem> {
  items: I[]
  navigation: NavigationAdapter
  extensions?: RecentUpdatesExtensions<I>
}

export function RecentUpdatesView<I extends OfficialRecentUpdateItem>({
  items, navigation, extensions: ext = {}
}: RecentUpdatesViewProps<I>) {
  return <section>
    <h2 className="mb-4 text-lg font-bold sm:mb-6 sm:text-xl">最近更新</h2>
    {!items.length && <p>暂无更新</p>}
    <ol className="ml-2 border-l border-slate-400/40">
      {items.map((item, i) => {
        const href = navigation.getReleaseHref(item.releaseSlug)
        return <li key={i} className="relative space-y-2 pb-5 pl-5 sm:pb-7 sm:pl-6">
          <span className="absolute top-1 -left-1.5 size-3 rounded-full bg-sky-500" />
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <time dateTime={item.detectedAt}>{formatJpDate(item.detectedAt.slice(0,10))}</time>
            <BrandBadge brand={item.brand} label={item.brandLabel} />
            {item.changeType}{ext.renderItemBadges?.(item)}
          </div>
          <a className="block font-semibold hover:underline" href={href} onClick={e => navigation.onNavigate?.(href,e)}>{item.title}</a>
          <p className="text-sm opacity-75">{item.summary}</p>
          {ext.renderItemActions?.(item)}
        </li>
      })}
    </ol>
  </section>
}
