"use client";

import Link from "next/link";
import { actionName, eventDetails, useWords, type AdminEvent } from "@/lib/admin";

export function Events({ events }: { events: AdminEvent[] }) {
  const { language, day, time } = useWords();
  const bangla = language === "bn";
  return (
    <ul className="divide-y divide-line">
      {events.map((event) => (
        <li key={event.id} className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-x-4 py-2.5">
          <span className="num text-sm leading-6 text-ink-2">{day(event.created_at)}<span className="block leading-5">{time(event.created_at)}</span></span>
          <div className="min-w-0">
            <p><span className="font-medium">{actionName(event.action, bangla)}</span>{event.shop && <>, <Link className="text-brand-ink underline underline-offset-2" href={`/admin/shops?id=${event.shop.id}`}>{event.shop.name}</Link></>}</p>
            <p className="text-sm break-words text-ink-2">{[event.admin, eventDetails(event.data, bangla)].filter(Boolean).join(" · ")}</p>
          </div>
        </li>
      ))}
    </ul>
  );
}
