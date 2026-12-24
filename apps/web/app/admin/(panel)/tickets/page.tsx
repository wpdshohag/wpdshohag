"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { Conversation, type Message, type Ticket } from "@/components/conversation";
import { Button, Choice, Empty, Loading, LoadError, PageHead, Pager } from "@/components/ui";
import { useWords } from "@/lib/admin";
import { api, type Page } from "@/lib/api";
import { useSave } from "@/lib/session";

export default function AdminTickets() {
  return <Suspense><Tickets /></Suspense>;
}

function Tickets() {
  const id = useSearchParams().get("id");
  return id ? <Question key={id} id={id} /> : <List />;
}

function List() {
  const { w, t, day, time } = useWords();
  const [status, setStatus] = useState<Ticket["status"]>("open");
  const [page, setPage] = useState(1);
  const list = useQuery({ queryKey: ["admin", "tickets", status, page], queryFn: () => api<Page<Ticket & { shop: { id: string; name: string } }>>("GET", `admin/tickets?status=${status}&page=${page}`) });
  return (
    <>
      <PageHead title={w("প্রশ্ন", "Questions")} />
      <div className="px-4 pb-4 lg:px-8"><Choice hideLabel label={w("অবস্থা", "Status")} value={status} onChange={(value) => { setStatus(value); setPage(1); }} options={(["open", "answered", "closed"] as const).map((value) => ({ value, label: t(`support.${value}`) }))} /></div>
      {list.error ? <LoadError error={list.error} retry={() => list.refetch()} /> : !list.data ? <Loading /> : list.data.data.length === 0 ? <Empty title={w("কিছু নেই", "Nothing here")} hint={w("এই অবস্থায় কোনো প্রশ্ন নেই।", "There are no questions with this status.")} /> : (
        <ul className="divide-y divide-line border-y border-line bg-sheet">
          {list.data.data.map((ticket) => <li key={ticket.id}><Link href={`/admin/tickets?id=${ticket.id}`} className="block px-4 py-3 hover:bg-sunk lg:px-8"><span className="block font-semibold">{ticket.subject}</span><span className="num text-sm text-ink-2">{ticket.shop.name}, {day(ticket.last_message_at)}, {time(ticket.last_message_at)}</span></Link></li>)}
        </ul>
      )}
      {list.data && <Pager {...list.data.meta} onChange={setPage} />}
    </>
  );
}

function Question({ id }: { id: string }) {
  const { w } = useWords();
  const router = useRouter();
  const view = useQuery({ queryKey: ["admin", "ticket", id], queryFn: () => api<{ data: Ticket & { shop: { id: string; name: string; phone: string | null }; messages: Message[] } }>("GET", `admin/tickets/${id}`).then((r) => r.data) });
  const reply = useSave((body: string) => api("POST", `admin/tickets/${id}/messages`, { body }));
  const close = useSave(() => api("POST", `admin/tickets/${id}/close`), { onSuccess: () => router.push("/admin/tickets") });
  if (view.error) return <LoadError error={view.error} retry={() => view.refetch()} />;
  if (!view.data) return <Loading />;
  const ticket = view.data;
  return (
    <>
      <PageHead title={ticket.subject}>
        <div className="flex gap-2"><Button onClick={() => router.push("/admin/tickets")}>{w("সব প্রশ্ন", "All questions")}</Button>{ticket.status !== "closed" && <Button busy={close.isPending} onClick={() => close.mutate()}>{w("শেষ করুন", "Close")}</Button>}</div>
      </PageHead>
      <p className="px-4 pb-4 lg:px-8"><Link className="text-brand-ink underline underline-offset-2" href={`/admin/shops?id=${ticket.shop.id}`}>{ticket.shop.name}</Link>{ticket.shop.phone && <>, <a className="num underline underline-offset-2" href={`tel:${ticket.shop.phone}`}>{ticket.shop.phone}</a></>}</p>
      <Conversation messages={ticket.messages} label={w("উত্তর", "Answer")} action={w("উত্তর দিন", "Send answer")} busy={reply.isPending} error={reply.error ?? close.error} onSend={(body, clear) => reply.mutate(body, { onSuccess: clear })} />
    </>
  );
}
