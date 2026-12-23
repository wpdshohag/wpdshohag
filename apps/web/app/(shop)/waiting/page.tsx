"use client";

import Link from "next/link";
import { useState } from "react";
import { useToast } from "@/components/providers";
import { Button, Dialog, Empty, PageHead, Tag } from "@/components/ui";
import { ApiError } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useOnline, useQueue } from "@/lib/offline/hooks";
import { putQueued, removeQueued, type QueuedSale } from "@/lib/offline/store";
import { announceQueue, syncQueue } from "@/lib/offline/sync";
import { useSession } from "@/lib/session";

/** Sales that this device made without internet, and what became of each. */
export default function WaitingPage() {
  const { t, money, day, time, errorText } = useI18n();
  const { me } = useSession();
  const online = useOnline();
  const toast = useToast();
  const queue = useQueue();
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState<QueuedSale | null>(null);
  const mine = queue.filter((sale) => sale.userId === me.id);
  const others = queue.filter((sale) => sale.userId !== me.id && sale.state !== "synced").length;
  const waiting = mine.some((sale) => sale.state === "pending");

  const send = async () => {
    setBusy(true);
    const count = await syncQueue(me.id).catch(() => 0);
    announceQueue();
    setBusy(false);
    if (count) toast(t("offline.synced", { count }));
  };
  const retry = async (sale: QueuedSale) => { await putQueued({ ...sale, state: "pending", error: undefined }); announceQueue(); await send(); };

  return (
    <>
      <PageHead title={t("offline.title")}>{waiting && <Button look="primary" disabled={busy} onClick={send}>{t(busy ? "offline.sending" : "offline.send")}</Button>}</PageHead>
      <p className="max-w-prose px-4 pb-4 text-ink-2 lg:px-8">{t("offline.lead")}</p>
      {!online && waiting && <p className="px-4 pb-4 font-medium text-amber lg:px-8">{t("offline.banner.plain")}</p>}
      {others > 0 && <p className="px-4 pb-4 font-medium text-amber lg:px-8">{t("offline.others", { count: others })}</p>}
      {mine.length === 0 ? <Empty title={t("offline.empty")} hint={t("offline.empty.hint")} /> : (
        <ul className="divide-y divide-line border-y border-line bg-sheet">
          {[...mine].reverse().map((sale) => (
            <li key={sale.id} className="px-4 py-3 lg:px-8">
              <div className="flex items-center gap-4">
                <span className="min-w-0 flex-1">
                  <Link href={`/sales/view?id=local:${sale.id}`} className="block truncate text-lg leading-snug font-medium underline decoration-line-strong underline-offset-4">{sale.view.customer?.name ?? sale.view.products.join(", ")}</Link>
                  <span className="num text-sm text-ink-2">{sale.view.number}, {day(sale.soldAt)}, {time(sale.soldAt)}</span>
                </span>
                <Tag tone={sale.state === "failed" ? "khata" : sale.state === "synced" ? "green" : "amber"}>{t(sale.state === "failed" ? "offline.state.failed" : sale.state === "synced" ? "offline.state.synced" : "offline.pending")}</Tag>
                <span className="num w-20 text-right text-lg font-semibold">{money(sale.view.total)}</span>
              </div>
              {sale.state === "failed" && sale.error && (
                <div className="mt-2">
                  <p className="font-medium text-khata">{errorText(new ApiError(400, sale.error.code, sale.error.message, {}, sale.error.details))}</p>
                  <div className="mt-2 flex gap-2">
                    <Button disabled={busy} onClick={() => retry(sale)}>{t("offline.retry")}</Button>
                    <Button look="quiet" onClick={() => setRemoving(sale)}>{t("offline.remove")}</Button>
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {removing && (
        <Dialog title={t("offline.remove")} onClose={() => setRemoving(null)}>
          <p>{t("offline.remove.body")}</p>
          <ul className="my-4 border-y border-line py-2">{removing.view.items.map((item) => <li key={item.id} className="flex justify-between"><span>{item.name} × {item.quantity}</span><span className="num">{money(item.line_total)}</span></li>)}</ul>
          <Button look="danger" className="w-full" onClick={async () => { await removeQueued(removing.id); announceQueue(); setRemoving(null); }}>{t("offline.remove")}</Button>
        </Dialog>
      )}
    </>
  );
}
