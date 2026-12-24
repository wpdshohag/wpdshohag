"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { Button, Choice, ErrorNote, PageHead, Tag, TextArea } from "@/components/ui";
import { api, download } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import type { StringKey } from "@/lib/strings";
import { FIELDS, guessColumns, NEEDED, parseTable, toRecord, type ImportKind } from "@/lib/table";

const EXPORTS = ["products", "customers", "suppliers", "sales", "sale_items", "expenses", "payments"] as const;

export default function DataPage() {
  const { t } = useI18n();
  const get = useMutation({ mutationFn: (kind: string) => download(`export?kind=${kind}`) });
  return (
    <>
      <PageHead title={t("nav.data")} />
      <div className="divide-y divide-line border-y border-line bg-sheet">
        <Part title={t("data.import")} lead={t("data.import.lead")}><Import /></Part>
        <Part title={t("data.export")} lead={t("data.export.lead")}>
          <ul className="max-w-xl divide-y divide-line border-y border-line">
            {EXPORTS.map((kind) => (
              <li key={kind} className="flex min-h-12 items-center justify-between gap-4">
                <span className="font-medium">{t(`data.${kind}`)}</span>
                <button type="button" disabled={get.isPending} className="min-h-11 font-medium text-brand-ink underline underline-offset-4 disabled:opacity-50" onClick={() => get.mutate(kind)}>CSV</button>
              </li>
            ))}
          </ul>
          <div className="mt-3"><ErrorNote error={get.error} /></div>
          <p className="mt-3 max-w-prose text-ink-2">{t("books.from_data")} <Link href="/settings#backup" className="font-medium text-brand-ink underline underline-offset-4">{t("books.title")}</Link></p>
        </Part>
      </div>
    </>
  );
}

function Part({ title, lead, children }: { title: string; lead: string; children: ReactNode }) {
  return <section className="px-4 py-6 lg:px-8"><h2 className="text-xl font-semibold">{title}</h2><p className="mt-1 mb-5 max-w-prose text-ink-2">{lead}</p>{children}</section>;
}

const LABELS: Record<string, StringKey> = {
  name: "common.name", sale_price: "product.sale_price", unit: "product.unit", opening_stock: "product.opening", purchase_cost: "product.cost", category: "product.category", barcode: "product.barcode",
  min_stock: "product.min_stock", name_alt: "product.name_alt", phone: "common.phone", address: "common.address", credit_limit: "customer.limit", note: "common.note",
};
type Result = { status: "ready" | "exists" | "error" | "added" | "limit"; fields?: string[] };
const BATCH = 100;

function Import() {
  const { t, count: number } = useI18n();
  const client = useQueryClient();
  const [kind, setKind] = useState<ImportKind>("products");
  const [text, setText] = useState("");
  const [guess, setGuess] = useState<string[] | null>(null);
  const [titled, setTitled] = useState<boolean | null>(null);
  const [done, setDone] = useState(0);
  const [results, setResults] = useState<Result[] | null>(null);
  const label = (field: string) => t(field === "opening_balance" ? (kind === "customers" ? "customer.opening" : "supplier.opening") : LABELS[field]);

  const rows = parseTable(text);
  const width = Math.max(0, ...rows.slice(0, 50).map((row) => row.length));
  const guessed = guessColumns(kind, rows[0] ?? []);
  const hasTitles = titled ?? guessed.some(Boolean);
  // Without titles the columns are taken in the usual order, which the shopkeeper can change.
  const columns = Array.from({ length: width }, (_, i) => (guess ?? (hasTitles ? guessed : FIELDS[kind]))[i] ?? "");
  const body = hasTitles ? rows.slice(1) : rows;
  const missing = NEEDED[kind].filter((field) => !columns.includes(field));
  const change = (run: () => void) => { run(); setResults(null); setDone(0); };
  const restart = (value: string) => change(() => { setText(value); setGuess(null); setTitled(null); });

  const send = useMutation({
    mutationFn: async (check: boolean) => {
      const all: Result[] = [];
      setDone(0);
      for (let start = 0; start < body.length; start += BATCH) {
        const part = body.slice(start, start + BATCH).map((cells) => toRecord(kind, cells, columns));
        const { data } = await api<{ data: Result[] }>("POST", "import", { kind, check, rows: part });
        all.push(...data);
        setDone(all.length);
      }
      return all;
    },
    onSuccess: setResults,
    onSettled: (_, __, check) => { if (!check) void client.invalidateQueries(); },
  });
  const count = (status: Result["status"]) => results?.filter((r) => r.status === status).length ?? 0;
  const saved = !!results && count("ready") === 0 && send.variables === false;

  return (
    <div className="max-w-3xl space-y-5">
      <Choice label={t("data.kind")} value={kind} onChange={(v) => change(() => { setKind(v); setGuess(null); setTitled(null); })} options={(["products", "customers", "suppliers"] as const).map((value) => ({ value, label: t(`data.${value}`) }))} />
      <TextArea label={t("data.paste")} rows={5} value={text} onChange={restart} placeholder={FIELDS[kind].slice(0, 4).map(label).join("\t")} />
      <label className="inline-block cursor-pointer font-medium text-brand-ink underline underline-offset-4 has-focus-visible:outline-2">
        {t("data.file")}
        <input type="file" accept=".csv,.tsv,.txt,text/csv" className="sr-only" onChange={async (e) => { const file = e.target.files?.[0]; e.target.value = ""; if (file) restart(await file.text()); }} />
      </label>

      {body.length > 0 && (
        <>
          <label className="flex cursor-pointer items-center gap-3"><input type="checkbox" className="size-5 accent-brand" checked={hasTitles} onChange={(e) => change(() => { setTitled(e.target.checked); setGuess(null); })} />{t("data.header")}</label>
          <div>
            <h3 className="mb-2 font-medium">{t("data.columns")}</h3>
            <div className="overflow-x-auto border border-line-strong">
              <table className="w-full text-left">
                <thead className="border-b border-line-strong bg-sunk">
                  <tr>{columns.map((field, index) => (
                    <th key={index} className="p-2 font-normal">
                      <select aria-label={`${t("data.columns")} ${index + 1}`} value={field} className="min-h-10 w-full min-w-32 rounded-md border border-line-strong bg-sheet px-2"
                        onChange={(e) => change(() => setGuess(columns.map((c, i) => (i === index ? e.target.value : c === e.target.value ? "" : c))))}>
                        <option value="">{t("data.skip")}</option>
                        {FIELDS[kind].map((f) => <option key={f} value={f}>{label(f)}</option>)}
                      </select>
                    </th>
                  ))}</tr>
                </thead>
                <tbody className="divide-y divide-line">{body.slice(0, 5).map((row, r) => <tr key={r}>{columns.map((_, i) => <td key={i} className="max-w-52 truncate px-3 py-2">{row[i]}</td>)}</tr>)}</tbody>
              </table>
            </div>
          </div>
          {missing.length > 0 && <p className="font-medium text-amber">{t("data.need", { field: missing.map(label).join(", ") })}</p>}
          {results && (
            <div role="status" className="space-y-2">
              <p className="flex flex-wrap gap-2">
                {count("added") > 0 && <Tag tone="green">{t("data.done", { count: count("added") })}</Tag>}
                {count("ready") > 0 && <Tag tone="green">{t("data.ready")}: {number(count("ready"))}</Tag>}
                {count("limit") > 0 && <><Tag tone="khata">{t("data.limit")}: {number(count("limit"))}</Tag> <Link href="/plan" className="text-brand-ink underline underline-offset-4">{t("sub.see")}</Link></>}
                {count("exists") > 0 && <Tag>{t("data.exists")}: {number(count("exists"))}</Tag>}
                {count("error") > 0 && <Tag tone="khata">{t("data.error")}: {number(count("error"))}</Tag>}
              </p>
              <ul className="text-khata">{results.map((r, i) => ({ r, row: i + (hasTitles ? 2 : 1) })).filter(({ r }) => r.status === "error").slice(0, 10).map(({ r, row }) => <li key={row}>{t("data.row_error", { row, fields: (r.fields ?? []).map((f) => (f in LABELS || f === "opening_balance" ? label(f) : f)).join(", ") })}</li>)}</ul>
            </div>
          )}
          {send.isPending && <p>{t("data.checking", { done, total: body.length })}</p>}
          <ErrorNote error={send.error} />
          {send.error && send.variables === false && <p className="text-ink-2">{t("data.stopped")}</p>}
          {saved ? <Button onClick={() => restart("")}>{t("data.again")}</Button>
            : results && count("ready") > 0 ? <Button look="primary" busy={send.isPending} onClick={() => send.mutate(false)}>{t("data.save", { count: count("ready") })}</Button>
              : <Button look="primary" busy={send.isPending} disabled={missing.length > 0} onClick={() => send.mutate(true)}>{t("data.check")}</Button>}
        </>
      )}
    </div>
  );
}
