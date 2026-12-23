"use client";

import clsx from "clsx";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Empty, Loading, LoadError, PageHead, Tag } from "@/components/ui";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { loadNotices, noticeLinks, type Notice } from "@/lib/notices";
import { useSession } from "@/lib/session";
import { strings, type StringKey } from "@/lib/strings";

const MONEY = ["net_sales", "net_profit", "amount"];
const DATES = ["date", "ends_at", "until"];

export default function NoticesPage() {
  const { t, money, fullDay, day } = useI18n();
  const { can } = useSession();
  const client = useQueryClient();
  const news = useQuery({ queryKey: ["notices"], queryFn: loadNotices });
  // What was new when the page opened stays marked while it is being read.
  const [fresh, setFresh] = useState<Set<string> | null>(null);
  if (!fresh && news.data) setFresh(new Set(news.data.data.filter((n) => n.is_new).map((n) => n.id)));
  const unseen = news.data?.meta.new ?? 0;
  useEffect(() => {
    if (unseen) void api("POST", "notices/seen").then(() => client.invalidateQueries({ queryKey: ["notices"] })).catch(() => {});
  }, [unseen, client]);

  const text = (notice: Notice) => {
    const lost = notice.kind === "day_summary" && String(notice.data?.net_profit).startsWith("-");
    const key = `notice.${notice.kind}${lost ? ".loss" : ""}` as StringKey;
    if (!(key in strings)) return notice.kind;
    return t(key, Object.fromEntries(Object.entries(notice.data ?? {}).map(([name, value]) => [
      name, MONEY.includes(name) ? money(String(value).replace("-", "")) : DATES.includes(name) ? fullDay(String(value)) : value,
    ])));
  };
  const mayOpen = (href: string) => !href.startsWith("/plan") || can("manage_shop");

  if (news.error) return <LoadError error={news.error} retry={() => news.refetch()} />;
  return (
    <>
      <PageHead title={t("nav.notices")} />
      {!news.data ? <Loading /> : news.data.data.length === 0 ? <Empty title={t("notice.empty")} hint={t("notice.empty.hint")} /> : (
        <ul className="divide-y divide-line border-y border-line bg-sheet">
          {news.data.data.map((notice) => {
            const href = noticeLinks[notice.kind];
            const row = (
              <>
                <span className="num w-16 shrink-0 text-ink-2">{day(notice.created_at)}</span>
                <span className={clsx("min-w-0 flex-1", fresh?.has(notice.id) && "font-semibold")}>{text(notice)} {fresh?.has(notice.id) && <Tag tone="green">{t("notice.new")}</Tag>}</span>
              </>
            );
            return (
              <li key={notice.id}>
                {href && mayOpen(href)
                  ? <Link href={href} className="flex min-h-13 items-center gap-3 px-4 py-3 hover:bg-sunk lg:px-8">{row}<ChevronRight size={18} className="shrink-0 text-ink-3" aria-hidden /></Link>
                  : <div className="flex min-h-13 items-center gap-3 px-4 py-3 lg:px-8">{row}</div>}
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
