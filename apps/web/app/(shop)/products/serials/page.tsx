"use client";

import { useQuery } from "@tanstack/react-query";
import { ScanBarcode } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Scanner, useCanScan } from "@/components/scanner";
import { cleanSerial } from "@/components/serials";
import { Button, Empty, LoadError, Loading, PageHead, SearchBox, Tag } from "@/components/ui";
import { api } from "@/lib/api";
import { dhakaDate } from "@/lib/date";
import { useI18n } from "@/lib/i18n";
import type { StringKey } from "@/lib/strings";

type Found = {
  id: string; serial: string; status: "in_stock" | "sold" | "damaged" | "sent_back"; name: string;
  sales: { id: string; number: string; status: string; occurred_at: string; customer: { id: string; name: string; phone: string | null } | null; warranty_until: string | null; with_customer: boolean }[];
};

/** For a customer who comes back with a phone: who bought it, when, and whether the warranty still runs. */
export default function SerialsPage() {
  const { t, fullDay, day } = useI18n();
  const mayScan = useCanScan();
  const [text, setText] = useState("");
  const [wanted, setWanted] = useState("");
  const [scanning, setScanning] = useState(false);
  const found = useQuery({ queryKey: ["serials", wanted], enabled: wanted !== "", queryFn: () => api<{ data: Found[] }>("GET", `serials?${new URLSearchParams({ serial: wanted })}`).then((r) => r.data) });
  return (
    <>
      <PageHead title={t("serial.title")} />
      <form className="px-4 pb-6 lg:px-8" onSubmit={(e) => { e.preventDefault(); setWanted(cleanSerial(text)); }}>
        <p className="mb-3 max-w-prose text-ink-2">{t("serial.lead")}</p>
        <div className="flex max-w-xl gap-2">
          <div className="min-w-0 flex-1 [&_input]:max-w-none"><SearchBox value={text} onChange={setText} placeholder={t("serial.search")} /></div>
          {mayScan && <Button aria-label={t("pos.scan")} className="px-3" onClick={() => setScanning(true)}><ScanBarcode size={20} aria-hidden /></Button>}
          <Button type="submit" look="primary" disabled={!text.trim()}>{t("common.search")}</Button>
        </div>
      </form>
      {found.error ? <LoadError error={found.error} retry={() => found.refetch()} /> : wanted && !found.data ? <Loading rows={2} /> : found.data?.length === 0 ? <Empty title={t("serial.none")} hint={t("serial.none.hint")} /> : (
        found.data?.map((piece) => (
          <section key={piece.id} className="border-y border-line bg-sheet px-4 py-5 lg:px-8">
            <h2 className="text-xl font-semibold">{piece.name}</h2>
            <p className="num mb-3 text-ink-2">{piece.serial} <span className="ml-2"><Tag tone={piece.status === "in_stock" ? "green" : piece.status === "damaged" ? "khata" : "neutral"}>{t(`serial.${piece.status}` as StringKey)}</Tag></span></p>
            {piece.sales.length === 0 && piece.status !== "in_stock" && <p className="text-ink-2">{t("serial.no_sales")}</p>}
            <ul className="divide-y divide-line">
              {piece.sales.map((sale) => {
                const over = !!sale.warranty_until && sale.warranty_until < dhakaDate();
                return (
                  <li key={sale.id} className="py-3">
                    {sale.with_customer && <p className={`text-lg font-semibold ${over ? "text-khata" : "text-green-deep"}`}>{sale.warranty_until ? t(over ? "warranty.over" : "warranty.until", { date: fullDay(sale.warranty_until) }) : t("warranty.none")}</p>}
                    <p>{sale.customer ? <Link href={`/customers/view?id=${sale.customer.id}`} className="font-medium underline underline-offset-4">{sale.customer.name}</Link> : t("common.walkin")}{sale.customer?.phone && <a href={`tel:${sale.customer.phone}`} className="num ml-2 text-ink-2 underline underline-offset-2">{sale.customer.phone}</a>}</p>
                    <p className="text-ink-2"><Link href={`/sales/view?id=${sale.id}`} className="text-brand-ink underline underline-offset-4">{t("receipt.number")} {sale.number}</Link>, {day(sale.occurred_at)}{sale.status === "reversed" && <> <Tag>{t("receipt.cancelled")}</Tag></>}</p>
                  </li>
                );
              })}
            </ul>
          </section>
        ))
      )}
      {scanning && <Scanner onClose={() => setScanning(false)} onCode={(code) => { setText(code); setWanted(cleanSerial(code)); setScanning(false); }} />}
    </>
  );
}
