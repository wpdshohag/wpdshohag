"use client";

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Events } from "@/components/admin/events";
import { Loading, LoadError, PageHead, Pager } from "@/components/ui";
import { useWords, type AdminEvent } from "@/lib/admin";
import { api, type Page } from "@/lib/api";

export default function AdminActivity() {
  const { w } = useWords();
  const [page, setPage] = useState(1);
  const events = useQuery({ queryKey: ["admin", "events", page], placeholderData: (previous) => previous, queryFn: () => api<Page<AdminEvent>>("GET", `admin/events?page=${page}`) });
  return (
    <>
      <PageHead title={w("আমরা যা করেছি", "What we did")} />
      <p className="max-w-prose px-4 pb-4 text-ink-2 lg:px-8">{w("প্যানেল থেকে কে কখন কী করেছে। এই লেখা কেউ বদলাতে বা মুছতে পারে না।", "Who did what from this panel, and when. Nobody can change or remove these lines.")}</p>
      {events.error ? <LoadError error={events.error} retry={() => events.refetch()} /> : !events.data ? <Loading /> : <div className="border-y border-line bg-sheet px-4 lg:px-8"><Events events={events.data.data} /></div>}
      {events.data && <Pager {...events.data.meta} onChange={setPage} />}
    </>
  );
}
