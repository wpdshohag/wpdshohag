"use client";

import { useQuery } from "@tanstack/react-query";
import { ChevronRight } from "lucide-react";
import { useState } from "react";
import { Conversation, type Message, type Ticket } from "@/components/conversation";
import { useToast } from "@/components/providers";
import { Button, buttonClass, Dialog, Empty, ErrorNote, Loading, LoadError, PageHead, Tag, TextArea, TextField } from "@/components/ui";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useSave } from "@/lib/session";

export default function SupportPage() {
  const { t, day } = useI18n();
  const [open, setOpen] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const list = useQuery({ queryKey: ["support"], queryFn: () => api<{ data: Ticket[]; meta: { phone: string | null } }>("GET", "support") });
  if (open) return <Question id={open} onBack={() => setOpen(null)} />;
  if (list.error) return <LoadError error={list.error} retry={() => list.refetch()} />;
  const phone = list.data?.meta.phone;
  return (
    <>
      <PageHead title={t("nav.support")}>
        <div className="flex flex-wrap gap-2">
          {phone && <a className={buttonClass()} href={`tel:${phone}`}>{t("support.call")}, <span className="num">{phone}</span></a>}
          <Button look="primary" onClick={() => setAsking(true)}>{t("support.new")}</Button>
        </div>
      </PageHead>
      {!list.data ? <Loading rows={3} /> : list.data.data.length === 0 ? <Empty title={t("support.empty")} hint={t("support.lead")} /> : (
        <ul className="divide-y divide-line border-y border-line bg-sheet">
          {list.data.data.map((ticket) => (
            <li key={ticket.id}>
              <button type="button" className="flex min-h-14 w-full items-center gap-3 px-4 py-2 text-left hover:bg-sunk lg:px-8" onClick={() => setOpen(ticket.id)}>
                <span className="min-w-0 flex-1"><span className="block truncate font-medium">{ticket.subject}</span><span className="num text-sm text-ink-2">{day(ticket.last_message_at)}</span></span>
                <Tag tone={ticket.status === "answered" ? "green" : "neutral"}>{t(`support.${ticket.status}`)}</Tag>
                <ChevronRight size={18} className="text-ink-3" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
      {asking && <Ask onClose={() => setAsking(false)} onSaved={(id) => { setAsking(false); setOpen(id); }} />}
    </>
  );
}

function Ask({ onClose, onSaved }: { onClose: () => void; onSaved: (id: string) => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const save = useSave(() => api<{ data: Ticket }>("POST", "support", { subject: subject.trim(), body: body.trim() }), { onSuccess: ({ data }) => { toast(t("support.sent")); onSaved(data.id); } });
  return (
    <Dialog title={t("support.new")} onClose={onClose}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <TextField required label={t("support.subject")} value={subject} onChange={setSubject} maxLength={160} />
        <TextArea label={t("support.body")} value={body} onChange={setBody} rows={6} />
        <ErrorNote error={save.error} />
        <Button type="submit" look="primary" className="w-full" busy={save.isPending} disabled={!subject.trim() || !body.trim()}>{t("support.send")}</Button>
      </form>
    </Dialog>
  );
}

function Question({ id, onBack }: { id: string; onBack: () => void }) {
  const { t } = useI18n();
  const view = useQuery({ queryKey: ["support", id], queryFn: () => api<{ data: Ticket & { messages: Message[] } }>("GET", `support/${id}`).then((r) => r.data) });
  const reply = useSave((body: string) => api("POST", `support/${id}/messages`, { body }));
  if (view.error) return <LoadError error={view.error} retry={() => view.refetch()} />;
  if (!view.data) return <Loading rows={3} />;
  return (
    <>
      <PageHead title={view.data.subject}><Button onClick={onBack}>{t("support.back")}</Button></PageHead>
      <Conversation messages={view.data.messages} label={t("support.reply")} action={t("support.send")} busy={reply.isPending} error={reply.error} onSend={(body, clear) => reply.mutate(body, { onSuccess: clear })} />
    </>
  );
}
