"use client";

import { useState } from "react";
import { useI18n } from "@/lib/i18n";
import { Button, ErrorNote, TextArea } from "./ui";

export type Message = { id: string; body: string; created_at: string; from: "shop" | "platform"; name: string | null };
export type Ticket = { id: string; subject: string; status: "open" | "answered" | "closed"; last_message_at: string };

/** One question with its answers, as the shop and the platform both see it. */
export function Conversation({ messages, label, action, busy, error, onSend }: { messages: Message[]; label: string; action: string; busy: boolean; error: unknown; onSend: (body: string, clear: () => void) => void }) {
  const { day, time } = useI18n();
  const [body, setBody] = useState("");
  return (
    <>
      <ol className="divide-y divide-line border-y border-line bg-sheet">
        {messages.map((message) => (
          <li key={message.id} className="px-4 py-4 lg:px-8">
            <p className="mb-1 flex flex-wrap items-baseline gap-x-3">
              <span className={message.from === "platform" ? "font-semibold text-brand-ink" : "font-semibold"}>{message.from === "platform" ? "Khatapati" : message.name}</span>
              <span className="num text-sm text-ink-2">{day(message.created_at)}, {time(message.created_at)}</span>
            </p>
            <p className="max-w-prose break-words whitespace-pre-wrap">{message.body}</p>
          </li>
        ))}
      </ol>
      <form className="max-w-xl space-y-3 px-4 py-5 lg:px-8" onSubmit={(e) => { e.preventDefault(); onSend(body.trim(), () => setBody("")); }}>
        <TextArea label={label} value={body} onChange={setBody} />
        <ErrorNote error={error} />
        <Button type="submit" look="primary" busy={busy} disabled={!body.trim() || body.length > 4000}>{action}</Button>
      </form>
    </>
  );
}
