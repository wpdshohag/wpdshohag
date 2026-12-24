"use client";

import clsx from "clsx";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Bell, ChevronRight } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { loadNotices, noticeLinks, type Notice } from "@/lib/notices";
import { useSession } from "@/lib/session";
import { strings, type StringKey } from "@/lib/strings";
import { Button, buttonClass, Empty, Loading, LoadError, Tag } from "./ui";

const MONEY = ["net_sales", "net_profit", "amount"];
const DATES = ["date", "ends_at", "until"];

const madeLoss = (notice: Notice) => String(notice.data?.net_profit).startsWith("-");

function useNoticeText() {
  const { t, money, fullDay } = useI18n();
  return (notice: Notice) => {
    const key = `notice.${notice.kind}${notice.kind === "day_summary" && madeLoss(notice) ? ".loss" : ""}` as StringKey;
    if (!(key in strings)) return notice.kind;
    return t(key, Object.fromEntries(Object.entries(notice.data ?? {}).map(([name, value]) => [
      name, MONEY.includes(name) ? money(String(value).replace("-", "")) : DATES.includes(name) ? fullDay(String(value)) : value,
    ])));
  };
}

/** The bell and its list. A tap on the bell opens the list over the page, and a tap on one notice shows all of it there. */
export function NoticeBell() {
  const { t, count } = useI18n();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const unseen = useQuery({ queryKey: ["notices"], queryFn: loadNotices, staleTime: 120_000, retry: false }).data?.meta.new ?? 0;

  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => { if (!box.current?.contains(event.target as Node)) setOpen(false); };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") { setOpen(false); button.current?.focus(); } };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("pointerdown", outside); document.removeEventListener("keydown", escape); };
  }, [open]);

  return (
    <div ref={box} className="sm:relative">
      <button ref={button} type="button" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(!open)}
        aria-label={unseen ? `${t("nav.notices")}, ${t("notice.new")} ${count(unseen)}` : t("nav.notices")}
        className={clsx("relative grid size-11 shrink-0 place-items-center rounded-md hover:bg-sunk hover:text-ink", open ? "bg-sunk text-ink" : "text-ink-2")}>
        <Bell size={21} strokeWidth={1.9} aria-hidden />
        {unseen > 0 && <span aria-hidden className="num absolute top-1 right-1 min-w-4.5 rounded-sm bg-brand px-1 text-center text-xs leading-4.5 font-semibold text-on-brand">{count(unseen)}</span>}
      </button>
      {open && (
        <div role="dialog" aria-label={t("nav.notices")} className="absolute inset-x-0 top-full flex max-h-[70dvh] flex-col overflow-hidden border-y border-line-strong bg-sheet shadow-lg sm:left-auto sm:mt-1 sm:w-96 sm:rounded-md sm:border">
          <NoticeList onLeave={() => setOpen(false)} />
        </div>
      )}
    </div>
  );
}

/** The latest notices, or the one that was chosen. Showing the list counts as having seen it. */
export function NoticeList({ onLeave }: { onLeave: () => void }) {
  const { t, day } = useI18n();
  const text = useNoticeText();
  const client = useQueryClient();
  const news = useQuery({ queryKey: ["notices"], queryFn: loadNotices });
  const [chosen, setChosen] = useState<string | null>(null);
  const [last, setLast] = useState<string | null>(null);
  // What was new when the list opened stays marked while it is being read.
  const [fresh, setFresh] = useState<Set<string> | null>(null);
  if (!fresh && news.data) setFresh(new Set(news.data.data.filter((n) => n.is_new).map((n) => n.id)));
  const unseen = news.data?.meta.new ?? 0;
  useEffect(() => {
    if (unseen) void api("POST", "notices/seen").then(() => client.invalidateQueries({ queryKey: ["notices"] })).catch(() => {});
  }, [unseen, client]);

  const notice = news.data?.data.find((n) => n.id === chosen);
  if (notice) return <NoticeDetail notice={notice} onBack={() => { setLast(notice.id); setChosen(null); }} onLeave={onLeave} />;
  return (
    <>
      <div className="flex min-h-13 shrink-0 items-center justify-between border-b border-line pr-2 pl-4">
        <h2 className="text-lg font-semibold">{t("nav.notices")}</h2>
        <Button look="quiet" onClick={onLeave}>{t("common.close")}</Button>
      </div>
      <div className="min-h-0 overflow-y-auto">
        {news.data ? news.data.data.length === 0 ? <Empty title={t("notice.empty")} hint={t("notice.empty.hint")} /> : (
          <ul className="divide-y divide-line">
            {news.data.data.map((n) => (
              <li key={n.id}>
                <button type="button" autoFocus={n.id === last} onClick={() => setChosen(n.id)} className="flex min-h-14 w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-sunk">
                  <span className="min-w-0 flex-1">
                    <span className={clsx("line-clamp-2", fresh?.has(n.id) && "font-semibold")}>{text(n)}</span>
                    <span className="num text-sm text-ink-2">{day(n.created_at)}</span> {fresh?.has(n.id) && <Tag tone="brand">{t("notice.new")}</Tag>}
                  </span>
                  <ChevronRight size={18} className="shrink-0 text-ink-3" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        ) : news.error ? <LoadError error={news.error} retry={() => news.refetch()} /> : <Loading />}
      </div>
    </>
  );
}

function NoticeDetail({ notice, onBack, onLeave }: { notice: Notice; onBack: () => void; onLeave: () => void }) {
  const { t, money, count, fullDay, time } = useI18n();
  const { can } = useSession();
  const text = useNoticeText();
  const { kind, data } = notice;
  const href = noticeLinks[kind];
  const more = `notice.more.${kind}` as StringKey;
  const figures: [string, string][] = kind !== "day_summary" || !data ? [] : [
    [t("notice.sales"), count(Number(data.sales))], [t("notice.net_sales"), money(String(data.net_sales))],
    [t(madeLoss(notice) ? "notice.net_loss" : "notice.net_profit"), money(String(data.net_profit).replace("-", ""))],
  ];
  return (
    <>
      <div className="flex min-h-13 shrink-0 items-center justify-between border-b border-line px-2">
        <Button look="quiet" autoFocus onClick={onBack}><ArrowLeft size={18} aria-hidden /> {t("notice.back")}</Button>
        <Button look="quiet" onClick={onLeave}>{t("common.close")}</Button>
      </div>
      <div className="min-h-0 space-y-3 overflow-y-auto p-4">
        <p className="num text-sm whitespace-normal text-ink-2">{fullDay(notice.created_at)}, {time(notice.created_at)}</p>
        <p className="text-lg font-semibold break-words">{figures.length > 0 ? t("notice.day_of", { date: fullDay(String(data!.date)) }) : text(notice)}</p>
        {figures.length > 0 && (
          <dl className="divide-y divide-line border-y border-line">
            {figures.map(([label, value], i) => <div key={label} className="flex justify-between gap-4 py-2"><dt className="text-ink-2">{label}</dt><dd className={clsx("num font-semibold", i === 2 && madeLoss(notice) && "text-khata")}>{value}</dd></div>)}
          </dl>
        )}
        {more in strings && <p className="text-ink-2">{t(more)}</p>}
        {href && (href !== "/plan" || can("manage_shop")) && <Link href={href} onClick={onLeave} className={buttonClass("primary", "w-full")}>{t(`notice.go.${kind}` as StringKey)}</Link>}
      </div>
    </>
  );
}
