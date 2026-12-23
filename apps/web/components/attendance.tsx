"use client";

import clsx from "clsx";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { api } from "@/lib/api";
import { dhakaDate } from "@/lib/date";
import { useI18n } from "@/lib/i18n";
import { useSession } from "@/lib/session";
import type { StringKey } from "@/lib/strings";
import { Button, buttonClass, Choice, Empty, ErrorNote, inputClass, Loading, LoadError, PageHead } from "./ui";

export const MARKS = ["present", "half", "leave", "absent"] as const;
export type Mark = (typeof MARKS)[number];
export type MarkCounts = Record<Mark, number>;
type Person = { id: string; name: string; job: string | null };
type Day = { data: (Person & { status: Mark | null })[]; meta: { date: string; today: string } };
type Month = { data: (Person & MarkCounts & { days: Record<string, Mark> })[]; meta: { month: string; this_month: string } };

const chosen: Record<Mark, string> = { present: "bg-green text-sheet", half: "bg-amber-soft text-amber", leave: "bg-ink-2 text-page", absent: "bg-amber text-sheet" };
const written: Record<Mark, string> = { present: "text-green", half: "font-semibold text-amber", leave: "text-ink-2", absent: "bg-amber-soft font-bold text-amber" };
const step = "grid size-11 place-items-center rounded-md border border-line-strong bg-sheet hover:bg-sunk disabled:opacity-40";
const nextDay = (date: string, days: number) => dhakaDate(days, `${date}T12:00:00+06:00`);
const nextMonth = (month: string, by: number) => { const [year, number] = month.split("-").map(Number); return new Date(Date.UTC(year, number - 1 + by, 1)).toISOString().slice(0, 7); };

export function Attendance() {
  const { t } = useI18n();
  const [view, setView] = useState<"day" | "month">("day");
  return (
    <>
      <PageHead title={t("nav.attendance")}>
        <Choice hideLabel label={t("time.view")} value={view} onChange={setView} options={[{ value: "day", label: t("time.day") }, { value: "month", label: t("time.month") }]} />
      </PageHead>
      {view === "day" ? <DaySheet /> : <MonthSheet />}
    </>
  );
}

function NoPeople() {
  const { t } = useI18n();
  const { can } = useSession();
  return <Empty title={t("time.empty")} hint={t(can("manage_payroll") ? "time.empty.hint" : "time.empty.ask")}>{can("manage_payroll") && <Link href="/payroll" className={buttonClass("primary")}>{t("pay.add")}</Link>}</Empty>;
}

/** One tap per person. Each tap is saved at once, and a second tap on the same mark takes it away. */
function DaySheet() {
  const { t, longDay } = useI18n();
  const client = useQueryClient();
  const [date, setDate] = useState(() => dhakaDate());
  const today = dhakaDate();
  const list = useQuery({ queryKey: ["attendance", "day", date], queryFn: () => api<Day>("GET", `attendance?date=${date}`) });
  const save = useMutation({
    mutationKey: ["attendance"],
    // Quick taps are sent one after another, in the order they were made.
    scope: { id: "attendance" },
    mutationFn: ({ date, marks }: { date: string; marks: { worker_id: string; status: Mark | null }[] }) => api("PUT", "attendance", { date, marks }),
    // The mark shows under the finger. If the server refuses it, the list is read again.
    onMutate: ({ date, marks }) => client.setQueryData<Day>(["attendance", "day", date], (old) => old && { ...old, data: old.data.map((p) => ({ ...p, ...marks.find((m) => m.worker_id === p.id) })) }),
    // Reading the list again while another tap is on its way would show an older answer.
    onSettled: () => { if (client.isMutating({ mutationKey: ["attendance"] }) === 1) void client.invalidateQueries(); },
  });
  const people = list.data?.data ?? [];
  const blank = people.filter((p) => p.status === null);
  if (list.error) return <LoadError error={list.error} retry={() => list.refetch()} />;
  return (
    <>
      <div className="flex flex-wrap items-center gap-2 px-4 pb-4 lg:px-8">
        <button type="button" className={step} aria-label={t("time.day.before")} onClick={() => setDate(nextDay(date, -1))}><ChevronLeft size={20} aria-hidden /></button>
        <div className="w-40"><input type="date" aria-label={t("common.date")} className={inputClass} value={date} max={today} onChange={(e) => { if (e.target.value && e.target.value <= today) setDate(e.target.value); }} /></div>
        <button type="button" className={step} aria-label={t("time.day.after")} disabled={date >= today} onClick={() => setDate(nextDay(date, 1))}><ChevronRight size={20} aria-hidden /></button>
        <p className="px-2 text-lg font-medium">{date === today && `${t("report.today")}, `}{longDay(date)}</p>
      </div>
      {save.error && <div className="px-4 pb-4 lg:px-8"><ErrorNote error={save.error} /></div>}
      {!list.data ? <Loading /> : people.length === 0 ? <NoPeople /> : (
        <>
          <ul className="divide-y divide-line border-y border-line bg-sheet">
            {people.map((person) => (
              <li key={person.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 lg:px-8">
                <span className="min-w-40 flex-1"><span className="block text-lg leading-snug font-medium">{person.name}</span>{person.job && <span className="block text-sm text-ink-2">{person.job}</span>}</span>
                <div role="group" aria-label={person.name} className="grid w-full grid-cols-4 divide-x divide-line-strong overflow-hidden rounded-md border border-line-strong sm:w-96">
                  {MARKS.map((mark) => (
                    <button key={mark} type="button" aria-pressed={person.status === mark} onClick={() => save.mutate({ date, marks: [{ worker_id: person.id, status: person.status === mark ? null : mark }] })}
                      className={clsx("min-h-12 px-1 leading-tight font-medium focus-visible:-outline-offset-2", person.status === mark ? chosen[mark] : "text-ink-2 hover:bg-sunk")}>{t(`time.${mark}`)}</button>
                  ))}
                </div>
              </li>
            ))}
          </ul>
          <div className="flex min-h-19 flex-wrap items-center justify-between gap-3 px-4 py-4 lg:px-8">
            <p className="font-medium">{MARKS.map((mark) => [mark, people.filter((p) => p.status === mark).length] as const).filter(([, n]) => n > 0).map(([mark, n]) => t(`time.${mark}.count`, { count: n })).join(", ")}</p>
            {blank.length > 0 && <Button look="primary" onClick={() => save.mutate({ date, marks: blank.map((p) => ({ worker_id: p.id, status: "present" })) })}>{t(blank.length === people.length ? "time.all" : "time.rest")}</Button>}
          </div>
        </>
      )}
    </>
  );
}

/** The month as the paper register shows it: a line for each person and a column for each day. */
function MonthSheet() {
  const { t, count, month: monthName, longDay } = useI18n();
  const [month, setMonth] = useState(() => dhakaDate().slice(0, 7));
  const sheet = useQuery({ queryKey: ["attendance", "month", month], placeholderData: (previous) => previous, queryFn: () => api<Month>("GET", `attendance/month?month=${month}`) });
  if (sheet.error) return <LoadError error={sheet.error} retry={() => sheet.refetch()} />;
  if (!sheet.data) return <Loading />;
  const { data: people, meta } = sheet.data;
  const [year, number] = meta.month.split("-").map(Number);
  const days = Array.from({ length: new Date(Date.UTC(year, number, 0)).getUTCDate() }, (_, i) => `${meta.month}-${String(i + 1).padStart(2, "0")}`);
  const friday = (date: string) => new Date(`${date}T12:00:00Z`).getUTCDay() === 5;
  return (
    <>
      <div className="flex items-center gap-2 px-4 pb-4 lg:px-8">
        <button type="button" className={step} aria-label={t("common.previous")} onClick={() => setMonth(nextMonth(meta.month, -1))}><ChevronLeft size={20} aria-hidden /></button>
        <p className="min-w-40 text-center text-lg font-medium">{monthName(meta.month)}</p>
        <button type="button" className={step} aria-label={t("common.next")} disabled={meta.month >= meta.this_month} onClick={() => setMonth(nextMonth(meta.month, 1))}><ChevronRight size={20} aria-hidden /></button>
      </div>
      {people.length === 0 ? <NoPeople /> : (
        <>
          <div tabIndex={0} role="region" aria-label={monthName(meta.month)} className="overflow-x-auto border-y border-line-strong bg-sheet">
            <table className="border-separate border-spacing-0 text-center">
              <thead className="text-sm text-ink-2">
                <tr>
                  <th className="sticky left-0 z-10 min-w-32 border-r border-b border-line-strong bg-sheet px-4 text-left font-medium lg:pl-8">{t("common.name")}</th>
                  {MARKS.map((mark) => <th key={mark} className="border-r border-b border-line border-b-line-strong px-2 py-1 leading-tight font-medium">{t(`time.${mark}`)}</th>)}
                  {days.map((date) => <th key={date} className={clsx("num min-w-8 border-r border-b border-line border-b-line-strong py-1 font-medium", friday(date) && "bg-sunk")}>{count(Number(date.slice(8)))}</th>)}
                </tr>
              </thead>
              <tbody>
                {people.map((person) => (
                  <tr key={person.id}>
                    <th className="sticky left-0 z-10 max-w-40 truncate border-r border-b border-line border-r-line-strong bg-sheet px-4 py-2 text-left font-medium lg:pl-8">{person.name}</th>
                    {MARKS.map((mark) => <td key={mark} className={clsx("num border-r border-b border-line font-semibold", person[mark] === 0 && "text-ink-3")}>{count(person[mark])}</td>)}
                    {days.map((date) => {
                      const mark = person.days[date];
                      return <td key={date} title={mark && `${longDay(date)}: ${t(`time.${mark}`)}`} className={clsx("border-r border-b border-line", mark ? written[mark] : friday(date) && "bg-sunk")}>{mark && <><span aria-hidden>{t(`time.${mark}.sign` as StringKey)}</span><span className="sr-only">{t(`time.${mark}`)}</span></>}</td>;
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="flex flex-wrap gap-x-5 gap-y-1 px-4 py-3 text-ink-2 lg:px-8">{MARKS.map((mark) => <span key={mark}><span className={clsx("inline-block min-w-6 text-center", written[mark])}>{t(`time.${mark}.sign`)}</span> {t(`time.${mark}`)}</span>)}</p>
        </>
      )}
    </>
  );
}
