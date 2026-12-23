"use client";

import clsx from "clsx";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { api, type Page, type Product } from "@/lib/api";
import { dhakaDate } from "@/lib/date";
import { useI18n } from "@/lib/i18n";
import { compareQuantity, isZero, parseNumber, sumQuantity, trimQuantity } from "@/lib/money";
import { useSave, useSession } from "@/lib/session";
import { useToast } from "./providers";
import { Button, Choice, Dialog, Empty, ErrorNote, Loading, LoadError, NumberField, PageHead, Pager, Tag, TextField } from "./ui";

type Lot = { id: string; batch_no: string | null; quantity: string; expires_on: string };
type ExpiringLot = Lot & { name: string; unit: string };

/** What is on the shelf by expiry date, inside the product's own page. */
export function ProductLots({ product }: { product: Product }) {
  const { t, quantity, unit, fullDay } = useI18n();
  const { can } = useSession();
  const [open, setOpen] = useState<"date" | Lot | null>(null);
  const lots = useQuery({ queryKey: ["products", product.id, "lots"], queryFn: () => api<{ data: Lot[] }>("GET", `products/${product.id}/lots`).then((r) => r.data) });
  if (lots.error) return <ErrorNote error={lots.error} />;
  if (!lots.data || (!product.tracks_expiry && lots.data.length === 0)) return null;
  const undated = lots.data.reduce((left, lot) => sumQuantity(left, `-${lot.quantity}`), product.stock);
  const loose = compareQuantity(undated, "0") > 0;
  return (
    <section className="mt-6">
      <h3 className="font-semibold">{t("expiry.lots")}</h3>
      <p className="mb-2 text-sm text-ink-2">{t("expiry.order")}</p>
      <ul className="divide-y divide-line border-y border-line">
        {lots.data.map((lot) => (
          <li key={lot.id} className="flex min-h-12 items-center gap-3 py-1">
            <span className={clsx("num flex-1", lot.expires_on < dhakaDate() && "font-medium text-khata")}>{fullDay(lot.expires_on)}{lot.batch_no && <span className="ml-2 text-sm text-ink-2">{lot.batch_no}</span>}</span>
            <span className="num font-semibold">{quantity(lot.quantity)} {unit(product.unit)}</span>
            {can("adjust_stock") && <Button look="quiet" className="-mr-2 px-2" onClick={() => setOpen(lot)}>{t("common.edit")}</Button>}
          </li>
        ))}
        {loose && (
          <li className="flex min-h-12 items-center justify-between gap-3 py-1 text-ink-2">
            <span>{t("expiry.none_left", { stock: quantity(undated), unit: unit(product.unit) })}</span>
            {can("adjust_stock") && <Button look="quiet" className="-mr-2 px-2" onClick={() => setOpen("date")}>{t("expiry.write")}</Button>}
          </li>
        )}
      </ul>
      {open === "date" && <DateForm product={product} undated={undated} onClose={() => setOpen(null)} />}
      {open && open !== "date" && <DiscardForm lot={{ ...open, name: product.name, unit: product.unit }} onClose={() => setOpen(null)} />}
    </section>
  );
}

function DateForm({ product, undated, onClose }: { product: Product; undated: string; onClose: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const [amount, setAmount] = useState(trimQuantity(undated));
  const [date, setDate] = useState("");
  const [batch, setBatch] = useState("");
  const parsed = parseNumber(amount, 3);
  const save = useSave(() => api("POST", `products/${product.id}/lots`, { quantity: parsed, expires_on: date, batch_no: batch.trim() || null }), { onSuccess: () => { toast(t("common.saved")); onClose(); } });
  return (
    <Dialog title={`${t("expiry.write")}: ${product.name}`} onClose={onClose}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <TextField type="date" required label={t("expiry.date")} value={date} onChange={setDate} />
        <NumberField decimals={3} label={t("pos.quantity")} value={amount} onChange={setAmount} />
        <TextField optional label={t("expiry.batch")} value={batch} onChange={setBatch} maxLength={60} />
        <ErrorNote error={save.error} />
        <Button type="submit" look="primary" className="w-full" busy={save.isPending} disabled={!date || !parsed || isZero(parsed)}>{t("common.save")}</Button>
      </form>
    </Dialog>
  );
}

function DiscardForm({ lot, onClose }: { lot: ExpiringLot; onClose: () => void }) {
  const { t, fullDay, unit } = useI18n();
  const toast = useToast();
  const [amount, setAmount] = useState(trimQuantity(lot.quantity));
  const [reason, setReason] = useState(() => (lot.expires_on < dhakaDate() ? t("expiry.expired") : ""));
  const parsed = parseNumber(amount, 3);
  const over = !!parsed && compareQuantity(parsed, lot.quantity) > 0;
  const discard = useSave(() => api("POST", `lots/${lot.id}/discard`, { quantity: parsed, reason: reason.trim() }), { onSuccess: () => { toast(t("expiry.discarded")); onClose(); } });
  const undate = useSave(() => api("POST", `lots/${lot.id}/undate`), { onSuccess: () => { toast(t("expiry.undated")); onClose(); } });
  return (
    <Dialog title={lot.name} onClose={onClose}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); discard.mutate(); }}>
        <p className="text-lg">{t("expiry.date")}: <strong className="num">{fullDay(lot.expires_on)}</strong>{lot.batch_no && `, ${lot.batch_no}`}</p>
        <p className="text-ink-2">{t("expiry.discard.body")}</p>
        <NumberField decimals={3} label={`${t("pos.quantity")} (${unit(lot.unit)})`} value={amount} onChange={setAmount} error={over ? t("error.lot_too_small", { available: trimQuantity(lot.quantity) }) : undefined} />
        <TextField label={t("common.reason")} value={reason} onChange={setReason} maxLength={255} />
        <ErrorNote error={discard.error ?? undate.error} />
        <div className="flex flex-wrap gap-2">
          <Button type="submit" look="danger" className="flex-1" busy={discard.isPending} disabled={!parsed || isZero(parsed) || over || !reason.trim()}>{t("expiry.discard")}</Button>
          <Button busy={undate.isPending} onClick={() => undate.mutate()}>{t("expiry.undate")}</Button>
        </div>
      </form>
    </Dialog>
  );
}

export function ExpiringGoods() {
  const { t, quantity, unit, fullDay } = useI18n();
  const { can } = useSession();
  const [days, setDays] = useState<"0" | "30" | "90">("30");
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<ExpiringLot | null>(null);
  const list = useQuery({ queryKey: ["lots", days, page], queryFn: () => api<Page<ExpiringLot, { today: string }>>("GET", `lots?days=${days}&page=${page}`), placeholderData: (previous) => previous });
  return (
    <>
      <PageHead title={t("expiry.title")} />
      <div className="px-4 pb-4 lg:px-8">
        <Choice hideLabel label={t("common.show")} value={days} onChange={(v) => { setDays(v); setPage(1); }} options={[{ value: "0", label: t("expiry.today") }, { value: "30", label: t("expiry.days", { count: 30 }) }, { value: "90", label: t("expiry.days", { count: 90 }) }]} />
      </div>
      {list.error ? <LoadError error={list.error} retry={() => list.refetch()} /> : !list.data ? <Loading /> : list.data.data.length === 0 ? <Empty title={t("expiry.empty")} hint={t("expiry.empty.hint")} /> : (
        <ul className="divide-y divide-line border-y border-line bg-sheet">
          {list.data.data.map((lot) => {
            const expired = lot.expires_on < list.data.meta.today;
            return (
              <li key={lot.id} className="flex min-h-16 items-center gap-4 px-4 py-2 lg:px-8">
                <span className="min-w-0 flex-1">
                  <span className="block text-lg leading-snug font-medium">{lot.name}</span>
                  <span className={clsx("num", expired ? "font-medium text-khata" : "text-ink-2")}>{fullDay(lot.expires_on)}</span>{lot.batch_no && <span className="text-ink-2">, {lot.batch_no}</span>}{expired && <span className="ml-2"><Tag tone="khata">{t("expiry.expired")}</Tag></span>}
                </span>
                <span className="num text-lg font-semibold">{quantity(lot.quantity)} <span className="font-normal text-ink-2">{unit(lot.unit)}</span></span>
                {can("adjust_stock") && <Button onClick={() => setOpen(lot)}>{t("expiry.discard")}</Button>}
              </li>
            );
          })}
        </ul>
      )}
      {list.data && <Pager {...list.data.meta} onChange={setPage} />}
      {open && <DiscardForm lot={open} onClose={() => setOpen(null)} />}
    </>
  );
}
