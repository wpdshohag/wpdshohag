"use client";

import clsx from "clsx";
import { useQuery } from "@tanstack/react-query";
import { useSearchParams } from "next/navigation";
import { useDeferredValue, useState } from "react";
import { api, type Page, type Product } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { compareQuantity, isZero, parseNumber, trimQuantity } from "@/lib/money";
import { useSave, useSession } from "@/lib/session";
import type { StringKey } from "@/lib/strings";
import { useToast } from "./providers";
import { Button, Choice, Dialog, Empty, ErrorNote, Loading, LoadError, NumberField, PageHead, Pager, SearchBox, SelectField, Tag, TextField, useFieldError } from "./ui";

type Filter = "all" | "low" | "inactive";
const UNITS = ["pc", "kg", "g", "litre", "metre", "packet", "dozen", "box", "sack"] as const;
const plain = (value: string | null | undefined) => (value ? value.replace(/\.00$/, "") : "");

export function Products() {
  const params = useSearchParams();
  const { t, money, quantity, unit } = useI18n();
  const { can } = useSession();
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<Filter>(params.get("filter") === "low" ? "low" : "all");
  const [page, setPage] = useState(1);
  const [adding, setAdding] = useState(params.get("add") === "1" && can("manage_products"));
  const [open, setOpen] = useState<Product | null>(null);
  const query = useDeferredValue(search.trim());
  const list = useQuery({
    queryKey: ["products", "list", query, filter, page],
    queryFn: () => api<Page<Product>>("GET", `products?${new URLSearchParams({ search: query, filter: filter === "all" ? "" : filter, page: String(page) })}`),
    placeholderData: (previous) => previous,
  });
  const blank = list.data?.meta.total === 0 && !query && filter === "all";
  const add = can("manage_products") && <Button look="primary" onClick={() => setAdding(true)}>{t("product.add")}</Button>;

  return (
    <>
      <PageHead title={t("nav.products")}>{!blank && add}</PageHead>
      {list.error ? <LoadError error={list.error} retry={() => list.refetch()} /> : !list.data ? <Loading /> : blank ? (
        <Empty title={t("product.empty")} hint={t("product.empty.hint")}>{add}</Empty>
      ) : (
        <>
          <div className="flex flex-wrap gap-2 px-4 pb-4 lg:px-8">
            <SearchBox value={search} placeholder={t("product.search")} onChange={(v) => { setSearch(v); setPage(1); }} />
            <Choice<Filter> hideLabel label={t("common.show")} value={filter} onChange={(v) => { setFilter(v); setPage(1); }}
              options={[{ value: "all", label: t("common.all") }, { value: "low", label: t("product.low") }, { value: "inactive", label: t("product.inactive") }]} />
          </div>
          {list.data.data.length === 0 ? <Empty title={t("common.nothing")} hint={t("common.nothing.hint")} /> : (
            <div className="border-y border-line bg-sheet">
              <table className="w-full">
                <thead className="border-b border-line text-left text-sm text-ink-2 max-sm:sr-only">
                  <tr>
                    <th className="py-2 pl-4 font-medium lg:pl-8">{t("product.name")}</th>
                    <th className="px-3 py-2 text-right font-medium">{t("product.stock")}</th>
                    {can("view_cost") && <th className="px-3 py-2 text-right font-medium max-lg:hidden">{t("product.avg_cost")}</th>}
                    {can("view_cost") && <th className="px-3 py-2 text-right font-medium max-lg:hidden">{t("product.value")}</th>}
                    <th className="py-2 pr-4 pl-3 text-right font-medium lg:pr-8">{t("product.sale_price")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {list.data.data.map((product) => {
                    const low = !isZero(product.min_stock) && compareQuantity(product.stock, product.min_stock) <= 0;
                    return (
                      <tr key={product.id} className="relative hover:bg-sunk">
                        <td className="py-3 pl-4 lg:pl-8">
                          <button type="button" onClick={() => setOpen(product)} className="text-left text-lg leading-snug font-medium after:absolute after:inset-0">{product.name}</button>
                          {product.category && <span className="block text-sm text-ink-2">{product.category.name}</span>}
                        </td>
                        <td className="px-3 py-3 text-right">
                          <span className="num">{quantity(product.stock)} <span className="text-ink-2">{unit(product.unit)}</span></span>
                          {low && <span className="block"><Tag tone="amber">{t("product.low")}</Tag></span>}
                        </td>
                        {can("view_cost") && <td className="num px-3 py-3 text-right text-ink-2 max-lg:hidden">{money(product.average_cost ?? "0")}</td>}
                        {can("view_cost") && <td className="num px-3 py-3 text-right text-ink-2 max-lg:hidden">{money(product.stock_value ?? "0")}</td>}
                        <td className="num py-3 pr-4 pl-3 text-right text-lg font-semibold lg:pr-8">{money(product.sale_price)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          <Pager {...list.data.meta} onChange={setPage} />
        </>
      )}
      {adding && <ProductForm onClose={() => setAdding(false)} />}
      {open && <ProductView product={open} onClose={() => setOpen(null)} />}
    </>
  );
}

function ProductView({ product, onClose }: { product: Product; onClose: () => void }) {
  const { t, money, quantity, unit, day } = useI18n();
  const { can } = useSession();
  const toast = useToast();
  const [mode, setMode] = useState<"view" | "edit" | "count">("view");
  const history = useQuery({
    queryKey: ["products", product.id, "movements"], enabled: can("view_cost"),
    queryFn: () => api<Page<{ id: string; type: string; quantity: string; balance_after: string; reason: string | null; occurred_at: string; user: string }>>("GET", `products/${product.id}/movements`),
  });
  const toggle = useSave(() => api("PATCH", `products/${product.id}`, { is_active: !product.is_active }), { onSuccess: () => { toast(t("common.saved")); onClose(); } });
  if (mode === "edit") return <ProductForm product={product} onClose={onClose} />;
  if (mode === "count") return <CountForm product={product} onClose={onClose} />;

  return (
    <Dialog title={product.name} onClose={onClose}>
      <dl className="grid grid-cols-2 gap-x-6 gap-y-4">
        <div><dt className="text-ink-2">{t("product.stock")}</dt><dd className="num text-2xl font-bold">{quantity(product.stock)} {unit(product.unit)}</dd></div>
        <div><dt className="text-ink-2">{t("product.sale_price")}</dt><dd className="num text-2xl font-bold">{money(product.sale_price)}</dd></div>
        {product.average_cost && <div><dt className="text-ink-2">{t("product.avg_cost")}</dt><dd className="num font-semibold">{money(product.average_cost)}</dd></div>}
        {product.stock_value && <div><dt className="text-ink-2">{t("product.value")}</dt><dd className="num font-semibold">{money(product.stock_value)}</dd></div>}
        {product.barcode && <div className="col-span-2"><dt className="text-ink-2">{t("product.barcode")}</dt><dd className="num">{product.barcode}</dd></div>}
      </dl>
      <div className="mt-5 flex flex-wrap gap-2">
        {can("adjust_stock") && <Button onClick={() => setMode("count")}>{t("product.count")}</Button>}
        {can("manage_products") && <Button onClick={() => setMode("edit")}>{t("common.edit")}</Button>}
        {can("manage_products") && <Button look="quiet" busy={toggle.isPending} onClick={() => toggle.mutate()}>{t(product.is_active ? "product.stop" : "product.resume")}</Button>}
      </div>
      <div className="mt-3"><ErrorNote error={toggle.error ?? history.error} /></div>
      {history.data && history.data.data.length > 0 && (
        <section className="mt-6">
          <h3 className="mb-1 font-semibold">{t("product.history")}</h3>
          <ul className="divide-y divide-line border-y border-line">
            {history.data.data.map((m) => (
              <li key={m.id} className="flex items-baseline gap-3 py-2">
                <span className="num w-16 text-sm text-ink-2">{day(m.occurred_at)}</span>
                <span className="min-w-0 flex-1">{t(`move.${m.type}` as StringKey)}<span className="block text-sm text-ink-2">{[m.reason, m.user].filter(Boolean).join(", ")}</span></span>
                <span className={clsx("num font-medium", m.quantity.startsWith("-") ? "text-ink" : "text-green")}>{m.quantity.startsWith("-") ? "−" : "+"}{quantity(m.quantity.replace("-", ""))}</span>
                <span className="num w-16 text-right font-semibold">{quantity(m.balance_after)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </Dialog>
  );
}

function CountForm({ product, onClose }: { product: Product; onClose: () => void }) {
  const { t, quantity, unit } = useI18n();
  const toast = useToast();
  const [counted, setCounted] = useState("");
  const [reason, setReason] = useState("");
  const parsed = parseNumber(counted, 3);
  const save = useSave(() => api("POST", `products/${product.id}/count`, { quantity: parsed, reason: reason.trim() }), { onSuccess: () => { toast(t("common.saved")); onClose(); } });
  return (
    <Dialog title={`${t("product.count")}: ${product.name}`} onClose={onClose}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <p className="text-lg">{t("product.count.system", { stock: quantity(product.stock), unit: unit(product.unit) })}</p>
        <NumberField autoFocus decimals={3} label={t("product.count.actual")} value={counted} onChange={setCounted} className="min-h-14 text-2xl font-semibold" />
        <TextField label={t("product.count.reason")} placeholder={t("product.count.placeholder")} value={reason} onChange={setReason} maxLength={255} />
        <ErrorNote error={save.error} />
        <Button type="submit" look="primary" className="w-full" busy={save.isPending} disabled={!parsed || !reason.trim()}>{t("common.save")}</Button>
      </form>
    </Dialog>
  );
}

function ProductForm({ product, onClose }: { product?: Product; onClose: () => void }) {
  const { t, unit } = useI18n();
  const toast = useToast();
  const [form, setForm] = useState({
    name: product?.name ?? "", name_alt: product?.name_alt ?? "", unit: product?.unit ?? "pc", sale_price: plain(product?.sale_price),
    category: product?.category?.name ?? "", barcode: product?.barcode ?? "", min_stock: product && !isZero(product.min_stock) ? trimQuantity(product.min_stock) : "",
    opening_stock: "", purchase_cost: "",
  });
  const set = (field: keyof typeof form) => (value: string) => setForm((f) => ({ ...f, [field]: value }));
  const categories = useQuery({ queryKey: ["categories"], queryFn: () => api<{ data: { id: string; name: string }[] }>("GET", "categories").then((r) => r.data) });
  const optional = (value: string, decimals = 2) => (value === "" ? null : parseNumber(value, decimals));
  const numbers = [optional(form.min_stock, 3), optional(form.opening_stock, 3), optional(form.purchase_cost)];
  const needsCost = !!numbers[1] && !isZero(numbers[1]) && !numbers[2];
  const invalid = !form.name.trim() || !parseNumber(form.sale_price) || (form.min_stock !== "" && !numbers[0]) || (form.opening_stock !== "" && !numbers[1]) || needsCost;

  const save = useSave(() => api(product ? "PATCH" : "POST", product ? `products/${product.id}` : "products", {
    name: form.name.trim(), name_alt: form.name_alt.trim() || null, unit: form.unit, sale_price: parseNumber(form.sale_price),
    category: form.category.trim() || null, barcode: form.barcode.trim() || null, min_stock: numbers[0],
    ...(!product && { opening_stock: numbers[1], purchase_cost: numbers[2] }),
  }), { onSuccess: () => { toast(t("common.saved")); onClose(); } });
  const fieldError = useFieldError(save.error);
  const units: string[] = (UNITS as readonly string[]).includes(form.unit) ? [...UNITS] : [form.unit, ...UNITS];

  return (
    <Dialog title={t(product ? "product.edit" : "product.add")} onClose={onClose}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <TextField autoFocus required label={t("product.name")} value={form.name} onChange={set("name")} maxLength={160} error={fieldError("name")} />
        <div className="grid grid-cols-2 gap-3">
          <NumberField required label={t("product.sale_price")} value={form.sale_price} onChange={set("sale_price")} error={fieldError("sale_price")} />
          <SelectField label={t("product.unit")} value={form.unit} onChange={set("unit")}>{units.map((u) => <option key={u} value={u}>{unit(u)}</option>)}</SelectField>
        </div>
        {!product && (
          <div className="grid grid-cols-2 gap-3">
            <NumberField decimals={3} label={t("product.opening")} value={form.opening_stock} onChange={set("opening_stock")} error={fieldError("opening_stock")} />
            <NumberField label={t("product.cost")} value={form.purchase_cost} onChange={set("purchase_cost")} error={needsCost && form.purchase_cost === "" ? t("error.required") : fieldError("purchase_cost")} />
          </div>
        )}
        <details open={!!product} className="border-t border-line pt-3">
          <summary className="min-h-9 font-medium text-green">{t("product.more")}</summary>
          <div className="space-y-4 pt-3">
            <TextField optional label={t("product.name_alt")} hint={t("product.name_alt.hint")} value={form.name_alt} onChange={set("name_alt")} maxLength={160} />
            <TextField optional label={t("product.category")} value={form.category} onChange={set("category")} maxLength={80} list="categories" />
            <datalist id="categories">{categories.data?.map((c) => <option key={c.id} value={c.name} />)}</datalist>
            <TextField optional label={t("product.barcode")} value={form.barcode} onChange={set("barcode")} maxLength={60} onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); }} />
            <NumberField optional decimals={3} label={t("product.min_stock")} value={form.min_stock} onChange={set("min_stock")} />
          </div>
        </details>
        <ErrorNote error={save.error} />
        <Button type="submit" look="primary" className="w-full" busy={save.isPending} disabled={invalid}>{t("common.save")}</Button>
      </form>
    </Dialog>
  );
}
