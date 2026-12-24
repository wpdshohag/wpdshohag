"use client";

import clsx from "clsx";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Fragment, useState, type ReactNode } from "react";
import { api } from "@/lib/api";
import { bangla, useI18n } from "@/lib/i18n";
import { paisa } from "@/lib/money";
import { useSave, useSession } from "@/lib/session";
import { NAMED_BUYER_ABOVE, type Buyer, type CreditNote, type VatPapers } from "@/lib/vat";
import { useToast } from "./providers";
import { Button, buttonClass, Dialog, ErrorNote, Loading, LoadError, PageHead, TextField } from "./ui";

/** The VAT invoice of a sale (Mushak 6.3), or one of its credit notes (Mushak 6.7). The words on the forms are the law's own, so they stay in Bangla. */
export function VatInvoice() {
  const params = useSearchParams();
  const id = params.get("id") ?? "";
  const { t } = useI18n();
  const { can } = useSession();
  const [editing, setEditing] = useState(false);
  const view = useQuery({ queryKey: ["sale", id, "vat"], queryFn: () => api<{ data: VatPapers }>("GET", `sales/${id}/vat`).then((r) => r.data) });
  if (view.error) return <LoadError error={view.error} retry={() => view.refetch()} />;
  if (!view.data) return <Loading />;
  const papers = view.data;
  const note = papers.credit_notes.find((n) => n.number === params.get("note"));
  const unnamed = paisa(papers.total) > BigInt(NAMED_BUYER_ABOVE) * 100n && !(papers.buyer.name && papers.buyer.address && papers.buyer.vat_number);
  const page = (of?: CreditNote) => `/sales/vat?id=${id}${of ? `&note=${of.number}` : ""}`;
  const paper = (copy: string) => (note ? <CreditNotePaper papers={papers} note={note} copy={copy} /> : <InvoicePaper papers={papers} copy={copy} />);

  return (
    <>
      <div className="no-print">
        <PageHead title={note ? `${t("mushak.credit_note")} ${note.number}` : `${t("mushak.invoice")} ${papers.number}`}>
          <div className="flex flex-wrap gap-2">
            <Link href={`/sales/view?id=${id}`} className={buttonClass()}>{t("pos.receipt")}</Link>
            {!note && <Button onClick={() => setEditing(true)}>{t("mushak.buyer")}</Button>}
            <Button look="primary" onClick={() => window.print()}>{t("receipt.print")}</Button>
          </div>
        </PageHead>
        {papers.credit_notes.length > 0 && (
          <nav aria-label={t("mushak.papers")} className="flex flex-wrap gap-x-6 px-4 pb-3 lg:px-8">
            {[undefined, ...papers.credit_notes].map((of) => (
              <Link key={of?.number ?? "invoice"} href={page(of)} aria-current={of === note ? "page" : undefined} className={clsx("inline-flex min-h-11 items-center", of === note ? "font-semibold" : "text-brand-ink underline underline-offset-4")}>
                {of ? `${t("mushak.credit_note")} ${of.number}` : t("mushak.invoice")}
              </Link>
            ))}
          </nav>
        )}
        {!papers.seller.vat_number && <p className="mx-4 mb-4 max-w-3xl rounded-md bg-amber-soft px-3 py-2 lg:mx-8">{t("mushak.no_bin")} {can("manage_shop") && <Link href="/settings" className="font-medium underline underline-offset-2">{t("nav.settings")}</Link>}</p>}
        {!note && unnamed && <p className="mx-4 mb-4 max-w-3xl rounded-md bg-amber-soft px-3 py-2 lg:mx-8">{t("mushak.name_buyer")}</p>}
      </div>
      {paper("মূল কপি")}
      <div className="hidden break-before-page print:block">{paper("অনুলিপি")}</div>
      <p className="no-print max-w-3xl px-4 py-4 text-ink-2 lg:px-8">{t("mushak.copies")}</p>
      {editing && <BuyerForm id={id} buyer={papers.buyer} onClose={() => setEditing(false)} />}
    </>
  );
}

function BuyerForm({ id, buyer, onClose }: { id: string; buyer: Buyer; onClose: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const [form, setForm] = useState(() => Object.fromEntries(Object.entries(buyer).map(([key, value]) => [key, value ?? ""])) as Record<keyof Buyer, string>);
  const field = (name: keyof Buyer, label: string, maxLength: number) => <TextField optional label={label} value={form[name]} maxLength={maxLength} onChange={(value) => setForm((f) => ({ ...f, [name]: value }))} />;
  const save = useSave(() => api("PUT", `sales/${id}/vat`, Object.fromEntries(Object.entries(form).map(([key, value]) => [key, value.trim() || null]))), { onSuccess: () => { toast(t("common.saved")); onClose(); } });
  return (
    <Dialog title={t("mushak.buyer")} onClose={onClose}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        {field("name", t("common.name"), 120)}
        {field("address", t("common.address"), 255)}
        {field("vat_number", t("vat.number"), 20)}
        {field("national_id", t("mushak.national_id"), 20)}
        {field("destination", t("mushak.destination"), 255)}
        <ErrorNote error={save.error} />
        <Button type="submit" look="primary" className="w-full" busy={save.isPending}>{t("common.save")}</Button>
      </form>
    </Dialog>
  );
}

const cell = "border border-current/50 px-1.5 py-1 align-top";
const right = clsx(cell, "num text-right");

function Sheet({ form, copy, children }: { form: string; copy: string; children: ReactNode }) {
  return (
    <article className="paper mx-4 max-w-4xl overflow-x-auto border border-line-strong bg-white px-5 py-6 text-[#17191c] sm:px-8 lg:mx-8 print:text-[12px]">
      <div className="min-w-[44rem] print:min-w-0 print:pt-px">
        <div className="flex items-start justify-between gap-4">
          <span className="w-28 text-sm">{copy}</span>
          <p className="text-center leading-snug">গণপ্রজাতন্ত্রী বাংলাদেশ সরকার<br />জাতীয় রাজস্ব বোর্ড</p>
          <span className="w-28 text-right"><span className="border border-current px-2 py-0.5 font-semibold">{form}</span></span>
        </div>
        {children}
      </div>
    </article>
  );
}

function Facts({ facts, className }: { facts: [string, ReactNode][]; className?: string }) {
  return <dl className={clsx("grid grid-cols-[auto_1fr] content-start gap-x-2 gap-y-0.5", className)}>{facts.map(([label, value]) => <Fragment key={label}><dt>{label}:</dt><dd className="font-medium break-words">{value}</dd></Fragment>)}</dl>;
}

function InvoicePaper({ papers, copy }: { papers: VatPapers; copy: string }) {
  const { amount, count, quantity, unit, fullDay, time } = bangla;
  const { seller, buyer } = papers;
  return (
    <Sheet form="মূসক-৬.৩" copy={copy}>
      <h2 className="mt-2 text-center text-xl leading-tight font-bold">কর চালানপত্র</h2>
      <p className="text-center text-sm">[বিধি ৪০ এর উপ-বিধি (১) এর দফা (গ) ও দফা (চ) দ্রষ্টব্য]</p>
      {papers.cancelled && <p className="mx-auto mt-2 w-fit border-2 border-current px-4 font-bold">বাতিল</p>}
      <Facts className="mx-auto mt-3 w-fit" facts={[["নিবন্ধিত ব্যক্তির নাম", seller.name], ["নিবন্ধিত ব্যক্তির বিআইএন", seller.vat_number], ["চালানপত্র ইস্যুর ঠিকানা", seller.address]]} />
      <div className="mt-4 mb-3 grid grid-cols-[1.5fr_1fr] gap-6">
        <Facts facts={[["ক্রেতার নাম", buyer.name], ["ক্রেতার বিআইএন", buyer.vat_number], ["ক্রেতার ঠিকানা", buyer.address], ["সরবরাহের গন্তব্যস্থল", buyer.destination]]} />
        <Facts facts={[["চালানপত্র নম্বর", papers.number], ["ইস্যুর তারিখ", fullDay(papers.issued_at)], ["ইস্যুর সময়", time(papers.issued_at)]]} />
      </div>
      <table className="w-full border-collapse text-sm print:text-[10.5px]">
        <thead>
          <tr className="text-center">{["ক্রমিক", "পণ্য বা সেবার বর্ণনা (প্রযোজ্য ক্ষেত্রে ব্র্যান্ড নামসহ)", "সরবরাহের একক", "পরিমাণ", "একক মূল্য¹ (টাকায়)", "মোট মূল্য¹ (টাকায়)", "সম্পূরক শুল্কের পরিমাণ (টাকায়)", "মূল্য সংযোজন করের হার / সুনির্দিষ্ট কর", "মূল্য সংযোজন কর / সুনির্দিষ্ট কর এর পরিমাণ (টাকায়)", "সকল প্রকার শুল্ক ও করসহ মূল্য"].map((h) => <th key={h} className={clsx(cell, "leading-tight font-medium")}>{h}</th>)}</tr>
          <tr className="text-center text-xs">{Array.from({ length: 10 }, (_, i) => <td key={i} className="border border-current/50">({count(i + 1)})</td>)}</tr>
        </thead>
        <tbody>
          {papers.items.map((item, index) => (
            <tr key={index}>
              <td className={clsx(cell, "num text-center")}>{count(index + 1)}</td><td className={cell}>{item.name}</td><td className={cell}>{unit(item.unit)}</td><td className={right}>{quantity(item.quantity)}</td>
              <td className={right}>{amount(item.unit_price)}</td><td className={right}>{amount(item.value)}</td><td className={right}>{amount("0")}</td><td className={right}>{quantity(item.vat_rate)}%</td><td className={right}>{amount(item.vat)}</td><td className={right}>{amount(item.total)}</td>
            </tr>
          ))}
          <tr className="font-semibold"><td colSpan={5} className={right}>সর্বমোট</td><td className={right}>{amount(papers.value)}</td><td className={right}>{amount("0")}</td><td className={cell} /><td className={right}>{amount(papers.vat)}</td><td className={right}>{amount(papers.total)}</td></tr>
        </tbody>
      </table>
      <Signer facts={[["প্রতিষ্ঠান কর্তৃপক্ষের দায়িত্বপ্রাপ্ত ব্যক্তির নাম", seller.signer_name], ["পদবী", seller.signer_title], ["স্বাক্ষর", null], ["সীল", null]]} />
      <p className="mt-6 text-xs leading-snug">* উৎসে কর্তনযোগ্য সরবরাহের ক্ষেত্রে ফরমটি সমন্বিত কর চালানপত্র ও উৎসে কর কর্তন সনদপত্র হিসেবে বিবেচিত হইবে এবং উহা উৎসে কর কর্তনযোগ্য সরবরাহের ক্ষেত্রে প্রযোজ্য হবে।<br />¹ সকল প্রকার কর ব্যতীত মূল্য।</p>
    </Sheet>
  );
}

function CreditNotePaper({ papers, note, copy }: { papers: VatPapers; note: CreditNote; copy: string }) {
  const { amount, count, quantity, unit, fullDay, time } = bangla;
  const { seller, buyer } = papers;
  const sum = (label: string, value: string) => <tr><td colSpan={5} className={right}>{label}</td><td className={right}>{amount(value)}</td></tr>;
  return (
    <Sheet form="মূসক-৬.৭" copy={copy}>
      <h2 className="mt-2 text-center text-xl leading-tight font-bold">ক্রেডিট নোট</h2>
      <p className="text-center text-sm">[বিধি ৪০ এর উপ-বিধি (১) এর দফা (ছ) দ্রষ্টব্য]</p>
      <div className="my-4 grid grid-cols-2 gap-6">
        <div><p className="mb-1 font-semibold">ফেরত প্রদানকারী ব্যক্তির-</p><Facts facts={[["নাম", buyer.name], ["বিআইএন", buyer.vat_number], ["মূল চালান নম্বর", papers.number], ["মূল চালান ইস্যুর তারিখ", fullDay(papers.issued_at)]]} /></div>
        <div><p className="mb-1 font-semibold">ফেরত গ্রহণকারী ব্যক্তির-</p><Facts facts={[["নাম", seller.name], ["বিআইএন", seller.vat_number], ["ক্রেডিট নোট নম্বর", note.number], ["ইস্যুর তারিখ", fullDay(note.issued_at)], ["ইস্যুর সময়", time(note.issued_at)]]} /></div>
      </div>
      <table className="w-full border-collapse text-sm">
        <thead><tr className="text-center">{["ক্রমিক নং", "ফেরতপ্রাপ্ত সরবরাহের বিবরণ", "সরবরাহের একক", "পরিমাণ", "একক মূল্য¹ (টাকায়)", "মোট মূল্য¹ (টাকায়)"].map((h) => <th key={h} className={clsx(cell, "font-medium")}>{h}</th>)}</tr></thead>
        <tbody>
          {note.items.map((item, index) => <tr key={index}><td className={clsx(cell, "num text-center")}>{count(index + 1)}</td><td className={cell}>{item.name}</td><td className={cell}>{unit(item.unit)}</td><td className={right}>{quantity(item.quantity)}</td><td className={right}>{amount(item.unit_price)}</td><td className={right}>{amount(item.amount)}</td></tr>)}
          {sum("মোট মূল্য", note.total)}{sum("বাদ কর্তন²", "0")}{sum("মূসকসহ মূল্য", note.total)}{sum("মূসকের পরিমাণ", note.vat)}{sum("সম্পূরক শুল্কের পরিমাণ", "0")}{sum("মোট কর³", note.vat)}
        </tbody>
      </table>
      <p className="mt-4 min-h-14 border border-current/50 px-2 py-1"><span className="font-medium">ফেরতের কারণ:</span> {note.reason}</p>
      <Signer facts={[["দায়িত্বপ্রাপ্ত ব্যক্তির স্বাক্ষর", null], ["নাম", seller.signer_name], ["পদবী", seller.signer_title]]} />
      <p className="mt-6 text-xs leading-snug">¹ প্রতি একক পণ্য/সেবার মূসক ও সম্পূরক শুল্কসহ মূল্য।<br />² ফেরত প্রদানের জন্য কোনো ধরণের কর্তন থাকিলে উহার পরিমাণ।<br />³ মূসক ও সম্পূরক শুল্কের যোগফল।</p>
    </Sheet>
  );
}

/** Lines to sign on. What is not known stays an empty line for the pen. */
export function Signer({ facts }: { facts: [string, string | null][] }) {
  return <dl className="mt-10 grid w-fit grid-cols-[auto_14rem] items-end gap-x-3 gap-y-2.5">{facts.map(([label, value]) => <Fragment key={label}><dt>{label}:</dt><dd className="min-h-6 border-b border-dotted border-current font-medium">{value}</dd></Fragment>)}</dl>;
}
