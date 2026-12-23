"use client";

import clsx from "clsx";
import { useQuery } from "@tanstack/react-query";
import { Minus, Plus, ScanBarcode, UserRound, X } from "lucide-react";
import Link from "next/link";
import { useDeferredValue, useRef, useState } from "react";
import { PartyForm } from "@/components/party";
import { useToast } from "@/components/providers";
import { Scanner, useCanScan } from "@/components/scanner";
import { Button, buttonClass, Choice, DateField, Dialog, Empty, ErrorNote, Loading, LoadError, NumberField, SearchBox, TextField, useMethodOptions } from "@/components/ui";
import { api, ApiError, getConnection, isUnreachable, type Method, type Party, type Product, type Sale } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { addQuantity, compareQuantity, fromPaisa, isZero, lineTotal, paisa, parseNumber } from "@/lib/money";
import { useQueue } from "@/lib/offline/hooks";
import { localSale } from "@/lib/offline/local";
import type { SaleBody } from "@/lib/offline/store";
import { enqueue } from "@/lib/offline/sync";
import { tillCategories, tillCopy, tillCustomers, tillProducts } from "@/lib/offline/till";
import { newClientId, useSave, useSession } from "@/lib/session";

/** A line typed as an amount has a product that exists only on this bill. */
type CartLine = { product: Product; quantity: string; typed?: boolean };
const typedProduct = (name: string, price: string): Product => ({
  id: newClientId(), name, name_alt: null, unit: "pc", is_active: true, category: null, sku: null, barcode: null, sale_price: price, wholesale_price: null, min_stock: "0", stock: "0",
});

export default function PosPage() {
  const { t, money, count } = useI18n();
  const toast = useToast();
  const [typing, setTyping] = useState(false);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [clientId, setClientId] = useState(newClientId);
  const [discount, setDiscount] = useState("");
  const [customer, setCustomer] = useState<Party | null>(null);
  const [stage, setStage] = useState<"pick" | "bill" | "pay">("pick");
  const [done, setDone] = useState<Sale | null>(null);

  const subtotal = cart.reduce((sum, line) => sum + lineTotal(line.product.sale_price, parseNumber(line.quantity, 3) ?? "0"), 0n);
  const discountValue = discount === "" ? "0" : parseNumber(discount);
  const total = subtotal - paisa(discountValue ?? "0");
  const ready = cart.length > 0 && total >= 0n && discountValue !== null && cart.every((line) => { const q = parseNumber(line.quantity, 3); return q !== null && !isZero(q); });

  const add = (product: Product) => {
    navigator.vibrate?.(8);
    setCart((lines) => lines.some((l) => l.product.id === product.id)
      ? lines.map((l) => (l.product.id === product.id ? { product, quantity: addQuantity(parseNumber(l.quantity, 3) ?? "0", 1) } : l))
      : [...lines, { product, quantity: "1" }]);
  };
  const reset = () => { setCart([]); setDiscount(""); setCustomer(null); setClientId(newClientId()); setStage("pick"); };

  const bill = (
    <Bill {...{ cart, setCart, discount, setDiscount, subtotal, total, ready }} onClear={reset} onPay={() => setStage("pay")} />
  );

  return (
    <div className="lg:grid lg:h-[calc(100dvh-var(--bar,0px))] lg:grid-cols-[minmax(0,1fr)_24rem] lg:-mb-10 lg:overflow-hidden">
      <Picker onPick={add} cart={cart} onType={() => setTyping(true)} onMissing={() => toast(t("pos.barcode_missing"))} />
      <section aria-label={t("pos.cart")} className="hidden min-h-0 flex-col border-l border-line bg-sheet lg:flex">{bill}</section>

      {cart.length > 0 && (
        <button type="button" onClick={() => setStage("bill")} className="fixed inset-x-3 bottom-[calc(4.1rem+env(safe-area-inset-bottom))] z-20 flex min-h-14 items-center justify-between rounded-md bg-green px-4 text-lg font-semibold text-sheet lg:hidden">
          <span>{t("pos.cart")}, {t("pos.items", { count: cart.length })}</span><span className="num">{money(fromPaisa(total < 0n ? 0n : total))}</span>
        </button>
      )}
      {stage === "bill" && <Dialog title={t("pos.cart")} onClose={() => setStage("pick")}><div className="-m-5 flex max-h-[calc(92dvh-3.8rem)] flex-col">{bill}</div></Dialog>}
      {stage === "pay" && (
        <Payment {...{ total, customer, setCustomer, clientId, cart }} discount={discountValue ?? "0"} onClose={() => setStage("pick")}
          onPriceChange={(id, price) => setCart((lines) => lines.map((l) => (l.product.id === id ? { ...l, product: { ...l.product, sale_price: price } } : l)))}
          onDone={(sale) => { setDone(sale); reset(); }} />
      )}
      {typing && <AmountForm onClose={() => setTyping(false)} onAdd={(name, price) => { setCart((lines) => [...lines, { product: typedProduct(name, price), quantity: "1", typed: true }]); setTyping(false); }} />}
      {done && (
        <Dialog title={t("pos.done")} onClose={() => setDone(null)}>
          {done.id.startsWith("local:") && <p className="mb-4 rounded-md bg-amber-soft px-3 py-2 font-medium text-amber">{t("offline.done")}</p>}
          <dl className="space-y-1 text-lg">
            <div className="flex justify-between"><dt>{t("common.total")} ({done.number})</dt><dd className="num font-semibold">{money(done.total)}</dd></div>
            {!isZero(done.due) && <div className="flex justify-between text-khata"><dt>{t("receipt.due")}</dt><dd className="num font-semibold">{money(done.due)}</dd></div>}
            {!isZero(done.change) && (
              <div className="mt-3 flex items-baseline justify-between border-t border-line pt-3"><dt className="font-semibold">{t("pos.change")}</dt><dd className="num text-4xl font-bold text-green-deep">{money(done.change)}</dd></div>
            )}
          </dl>
          <div className="mt-6 flex gap-2">
            <Link href={`/sales/view?id=${done.id}`} className={buttonClass("plain", "flex-1")}>{t("pos.receipt")}</Link>
            <Button data-focus look="primary" className="flex-1" onClick={() => setDone(null)}>{t("pos.new")}</Button>
          </div>
        </Dialog>
      )}
      <span className="sr-only" role="status">{t("pos.items", { count: cart.length })} {count(cart.length)}</span>
    </div>
  );
}

function Picker({ onPick, cart, onMissing, onType }: { onPick: (product: Product) => void; cart: CartLine[]; onMissing: () => void; onType: () => void }) {
  const { t, money, quantity, unit } = useI18n();
  const { can, me, shop } = useSession();
  const toast = useToast();
  const [scanning, setScanning] = useState(false);
  const mayScan = useCanScan();
  const waiting = useQueue().filter((sale) => sale.state === "pending").length;
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const input = useRef<HTMLFormElement>(null);
  const query = useDeferredValue(search.trim());
  const products = useQuery({ queryKey: ["products", "pos", query, category, waiting], queryFn: () => tillProducts(me.id, shop.id, query, category), placeholderData: (previous) => previous });
  const categories = useQuery({ queryKey: ["categories"], queryFn: () => tillCategories(me.id, shop.id) });

  const pickCode = async (code: string) => {
    const found = await tillProducts(me.id, shop.id, code, "", 2).catch(() => null);
    const exact = found?.data.find((p) => p.barcode === code || p.sku === code) ?? (found?.data.length === 1 ? found.data[0] : null);
    if (exact) onPick(exact); else if (found && found.data.length === 0) onMissing();
    return exact ?? null;
  };
  /** A USB scanner types the code and presses Enter, faster than the list can refresh. */
  const submit = async () => {
    const code = search.trim();
    if (!code) return;
    if (await pickCode(code)) setSearch("");
    input.current?.querySelector("input")?.focus();
  };
  const blank = products.data?.meta.total === 0 && !query && !category;

  return (
    <section className="flex min-h-0 min-w-0 flex-col">
      <h1 className="sr-only">{t("nav.pos")}</h1>
      <div className="sticky top-0 z-10 space-y-3 border-b border-line bg-page px-4 py-3 lg:static">
        <div className="flex gap-2">
        <form ref={input} className="min-w-0 flex-1 [&_input]:min-h-12 [&_input]:max-w-none [&_input]:text-lg" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
          <SearchBox value={search} onChange={setSearch} placeholder={t("pos.search")} />
        </form>
        {mayScan && <Button aria-label={t("pos.scan")} title={t("pos.scan")} className="min-h-12 px-3" onClick={() => setScanning(true)}><ScanBarcode size={22} aria-hidden /></Button>}
        <Button className="min-h-12 px-3" onClick={onType}>{t("pos.amount")}</Button>
        </div>
        {!!categories.data?.length && (
          <div className="-mx-4 flex gap-1 overflow-x-auto px-4 [scrollbar-width:none]">
            {[{ id: "", name: t("common.all") }, ...categories.data].map((c) => (
              <button key={c.id} type="button" aria-pressed={category === c.id} onClick={() => setCategory(c.id)}
                className={clsx("min-h-10 shrink-0 rounded-md px-3 font-medium", category === c.id ? "bg-ink text-page" : "text-ink-2 hover:bg-sunk")}>{c.name}</button>
            ))}
          </div>
        )}
      </div>
      {scanning && <Scanner onClose={() => setScanning(false)} onCode={async (code) => { const product = await pickCode(code); if (product) toast(t("pos.scan.added", { name: product.name })); }} />}
      <div className="min-h-0 flex-1 overflow-y-auto pb-24 lg:pb-0">
        {products.error ? <LoadError error={products.error} retry={() => products.refetch()} /> : !products.data ? <Loading /> : blank ? (
          <Empty title={t("pos.no_products")} hint={t("pos.no_products.hint")}>{can("manage_products") && <Link href="/products?add=1" className={buttonClass("primary")}>{t("product.add")}</Link>}</Empty>
        ) : products.data.data.length === 0 ? <Empty title={t("common.nothing")} hint={t("common.nothing.hint")} /> : (
          <ul className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
            {products.data.data.map((product) => {
              const inCart = cart.find((l) => l.product.id === product.id);
              const out = compareQuantity(product.stock, "0") <= 0;
              const low = !isZero(product.min_stock) && compareQuantity(product.stock, product.min_stock) <= 0;
              return (
                <li key={product.id} className="border-r border-b border-line bg-sheet">
                  <button type="button" onClick={() => onPick(product)} className={clsx("flex h-full min-h-28 w-full flex-col justify-between p-3 text-left hover:bg-sunk active:bg-green-soft", inCart && "bg-green-soft")}>
                    <span className="flex items-start justify-between gap-2">
                      <span className="line-clamp-2 leading-snug font-medium">{product.name}</span>
                      {inCart && <span className="num rounded-sm bg-green px-1.5 font-semibold text-sheet">{quantity(parseNumber(inCart.quantity, 3) ?? "0")}</span>}
                    </span>
                    <span>
                      <span className="num block text-xl font-semibold">{money(product.sale_price)}</span>
                      <span className={clsx("block truncate text-sm", out ? "font-medium text-khata" : low ? "font-medium text-amber" : "text-ink-2")}>{out ? t("pos.out") : t("pos.left", { stock: quantity(product.stock), unit: unit(product.unit) })}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}

function Bill({ cart, setCart, discount, setDiscount, subtotal, total, ready, onClear, onPay }: {
  cart: CartLine[]; setCart: (update: (lines: CartLine[]) => CartLine[]) => void; discount: string; setDiscount: (v: string) => void;
  subtotal: bigint; total: bigint; ready: boolean; onClear: () => void; onPay: () => void;
}) {
  const { t, money, unit } = useI18n();
  const setQuantity = (id: string, quantity: string) => setCart((lines) => lines.map((l) => (l.product.id === id ? { ...l, quantity } : l)));
  const remove = (id: string) => setCart((lines) => lines.filter((l) => l.product.id !== id));
  const step = "grid size-11 place-items-center hover:bg-sunk";

  return (
    <>
      <div className="hidden items-center justify-between border-b border-line px-4 py-3 lg:flex">
        <h2 className="text-lg font-semibold">{t("pos.cart")}</h2>
        {cart.length > 0 && <button type="button" onClick={onClear} className="text-ink-2 underline underline-offset-4">{t("pos.clear")}</button>}
      </div>
      <ul className="min-h-24 flex-1 divide-y divide-line overflow-y-auto">
        {cart.length === 0 && <li className="px-4 py-8 text-ink-2">{t("pos.empty")}</li>}
        {cart.map(({ product, quantity }) => (
          <li key={product.id} className="px-4 py-2.5">
            <div className="flex items-start justify-between gap-2">
              <span className="min-w-0 pt-1 leading-snug font-medium">{product.name}</span>
              <button type="button" aria-label={`${t("pos.remove")}: ${product.name}`} onClick={() => remove(product.id)} className="grid size-8 shrink-0 place-items-center rounded-md text-ink-3 hover:bg-khata-soft hover:text-khata"><X size={17} aria-hidden /></button>
            </div>
            <div className="mt-1 flex items-center justify-between gap-3">
              <div className="flex items-center rounded-md border border-line-strong">
                <button type="button" aria-label={t("pos.minus")} className={step} onClick={() => { const q = parseNumber(quantity, 3) ?? "1"; if (compareQuantity(q, "1") <= 0) remove(product.id); else setQuantity(product.id, addQuantity(q, -1)); }}><Minus size={16} aria-hidden /></button>
                <input aria-label={`${t("pos.quantity")}: ${product.name}`} inputMode="decimal" value={quantity} onChange={(e) => setQuantity(product.id, e.target.value)} onFocus={(e) => e.target.select()}
                  aria-invalid={parseNumber(quantity, 3) === null} className="num h-11 w-16 border-x border-line bg-sheet text-center font-semibold aria-[invalid=true]:bg-khata-soft" />
                <button type="button" aria-label={t("pos.plus")} className={step} onClick={() => setQuantity(product.id, addQuantity(parseNumber(quantity, 3) ?? "0", 1))}><Plus size={16} aria-hidden /></button>
              </div>
              <span className="text-right">
                <span className="num block text-lg leading-tight font-semibold">{money(fromPaisa(lineTotal(product.sale_price, parseNumber(quantity, 3) ?? "0")))}</span>
                <span className="num text-sm text-ink-2">{money(product.sale_price)} / {unit(product.unit)}</span>
              </span>
            </div>
          </li>
        ))}
      </ul>
      {cart.length > 0 && (
        <div className="space-y-3 border-t border-line-strong bg-sheet p-4">
          <div className="flex items-center justify-between gap-4">
            <label htmlFor="discount" className="text-ink-2">{t("pos.discount")}</label>
            <input id="discount" inputMode="decimal" placeholder="0" value={discount} onChange={(e) => setDiscount(e.target.value)} aria-invalid={(discount !== "" && parseNumber(discount) === null) || total < 0n}
              className="num h-10 w-28 rounded-md border border-line-strong bg-sheet px-3 text-right aria-[invalid=true]:border-khata aria-[invalid=true]:text-khata" />
          </div>
          <div className="flex items-baseline justify-between">
            <span className="text-lg font-semibold">{t("pos.payable")}</span>
            <span>{total !== subtotal && total >= 0n && <s className="num mr-2 text-ink-3">{money(fromPaisa(subtotal))}</s>}<strong className="num text-3xl font-bold">{money(fromPaisa(total < 0n ? 0n : total))}</strong></span>
          </div>
          <Button look="primary" className="min-h-14 w-full text-xl" disabled={!ready} onClick={onPay}>{t("pos.pay")}</Button>
        </div>
      )}
    </>
  );
}

/** For small things that are not worth adding as products. */
function AmountForm({ onAdd, onClose }: { onAdd: (name: string, price: string) => void; onClose: () => void }) {
  const { t } = useI18n();
  const [amount, setAmount] = useState("");
  const [name, setName] = useState("");
  const price = parseNumber(amount);
  return (
    <Dialog title={t("pos.amount")} onClose={onClose}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (price) onAdd(name.trim() || t("pos.amount.default"), price); }}>
        <NumberField autoFocus label={t("common.amount")} value={amount} onChange={setAmount} className="min-h-14 text-2xl font-semibold" />
        <TextField optional label={t("pos.amount.name")} value={name} onChange={setName} maxLength={160} hint={t("pos.amount.hint")} />
        <Button type="submit" look="primary" className="w-full text-lg" disabled={!price || isZero(price)}>{t("pos.amount.add")}</Button>
      </form>
    </Dialog>
  );
}

function Payment({ total, cart, discount, customer, setCustomer, clientId, onClose, onDone, onPriceChange }: {
  total: bigint; cart: CartLine[]; discount: string; customer: Party | null; setCustomer: (c: Party | null) => void; clientId: string;
  onClose: () => void; onDone: (sale: Sale) => void; onPriceChange: (variantId: string, price: string) => void;
}) {
  const { t, money } = useI18n();
  const methods = useMethodOptions();
  const exact = fromPaisa(total).replace(/\.00$/, "");
  const [method, setMethod] = useState<Method>("cash");
  const [amount, setAmount] = useState(exact);
  const [reference, setReference] = useState("");
  const [split, setSplit] = useState(false);
  const [cashPart, setCashPart] = useState("");
  const [picking, setPicking] = useState(false);
  const [dueDate, setDueDate] = useState(customer?.due_date ?? "");
  const { me, shop } = useSession();

  const first = amount === "" ? "0" : parseNumber(amount);
  const second = !split || cashPart === "" ? "0" : parseNumber(cashPart);
  const given = paisa(first ?? "0") + paisa(second ?? "0");
  const difference = given - total;
  const due = difference < 0n ? -difference : 0n;
  const invalid = first === null || second === null;
  const tooMuchDigital = method !== "cash" && paisa(first ?? "0") > total;

  const body: SaleBody = {
    client_id: clientId, customer_id: customer?.draft ? null : customer?.id ?? null, invoice_discount: discount,
    ...(customer?.draft && { new_customer: { name: customer.name, phone: customer.phone! } }),
    ...(due > 0n && dueDate && { due_date: dueDate }),
    items: cart.map((l) => ({ variant_id: l.typed ? null : l.product.id, ...(l.typed && { name: l.product.name }), quantity: parseNumber(l.quantity, 3) ?? "0", unit_price: l.product.sale_price })),
    payments: [
      ...(isZero(first ?? "0") ? [] : [{ method, amount: first!, reference: method === "cash" ? null : reference || null }]),
      ...(isZero(second ?? "0") ? [] : [{ method: "cash", amount: second! }]),
    ],
  };
  const save = useSave(async (): Promise<{ data: Sale }> => {
    try {
      const { online, since } = getConnection();
      // The connection failed moments ago. The customer should not wait for it to fail again.
      if (!online && Date.now() - since < 15_000) throw new ApiError(0, "offline", "");
      return await api<{ data: Sale }>("POST", "sales", body, { timeout: 12_000 });
    } catch (error) {
      if (!isUnreachable(error)) throw error;
      // The answer may only be lost, so the same ID goes in the queue. The server records it once.
      const soldAt = new Date().toISOString();
      const copy = await tillCopy(me.id, shop.id).catch(() => null);
      const names = new Map(cart.filter((l) => !l.typed).map((l) => [l.product.id, l.product]));
      const view = localSale(body, soldAt, { me, shop, details: copy?.shop, customer, names });
      await enqueue({ id: clientId, userId: me.id, shopId: shop.id, soldAt, body: { ...body, offline: true, sold_at: soldAt }, view, state: "pending" });
      return { data: view };
    }
  }, {
    onSuccess: ({ data }) => onDone(data),
    onError: (error) => { if (error instanceof ApiError && error.code === "price_changed") onPriceChange(error.details.variant_id, error.details.price); },
  });
  const change = (set: (v: string) => void) => (value: string) => { set(value); save.reset(); };
  const notes = [100, 200, 500, 1000].filter((note) => BigInt(note) * 100n > total).slice(0, 3);

  if (picking) return <CustomerPicker onClose={() => setPicking(false)} onPick={(c) => { setCustomer(c); setPicking(false); save.reset(); }} />;
  return (
    <Dialog title={t("pos.pay")} onClose={onClose}>
      <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); if (due > 0n && !customer) setPicking(true); else save.mutate(); }}>
        <p className="flex items-baseline justify-between"><span className="text-lg">{t("pos.payable")}</span><strong className="num text-4xl leading-none font-bold">{money(fromPaisa(total))}</strong></p>
        <Choice label={t("method.label")} value={method} options={methods} onChange={(m) => { setMethod(m); if (m === "cash") setSplit(false); save.reset(); }} />
        <div>
          <NumberField autoFocus label={t("pos.received")} value={amount} onChange={change(setAmount)} onFocus={(e) => e.target.select()} className="min-h-14 text-2xl font-semibold" error={tooMuchDigital ? t("error.payment_too_large") : undefined} />
          <div className="mt-2 flex flex-wrap gap-2">
            <Button onClick={() => change(setAmount)(exact)}>{t("pos.full")}</Button>
            {method === "cash" && notes.map((note) => <Button key={note} className="num" onClick={() => change(setAmount)(String(note))}>{money(String(note))}</Button>)}
            <Button onClick={() => { change(setAmount)("0"); setSplit(false); }}>{t("pos.all_due")}</Button>
          </div>
        </div>
        {method !== "cash" && (
          <>
            {split ? <NumberField label={t("method.cash")} value={cashPart} onChange={change(setCashPart)} /> : <Button look="quiet" className="-ml-4" onClick={() => setSplit(true)}>{t("pos.split")}</Button>}
            <TextField optional label={t("common.reference")} value={reference} onChange={setReference} maxLength={60} hint={method === "bank" ? undefined : t("pos.unverified")} />
          </>
        )}
        <button type="button" onClick={() => setPicking(true)} className={clsx("flex min-h-14 w-full items-center gap-3 rounded-md border px-3 text-left hover:bg-sunk", due > 0n && !customer ? "border-khata" : "border-line-strong")}>
          <UserRound size={20} className="text-ink-2" aria-hidden />
          <span className="min-w-0 flex-1">
            <span className="block truncate font-medium">{customer?.name ?? t(due > 0n ? "pos.customer.need" : "common.walkin")}</span>
            {customer && !isZero(customer.balance) && <span className="num text-sm text-ink-2">{t("pos.prev_due")} {money(customer.balance)}</span>}
          </span>
          <span className="font-medium text-green">{t("pos.customer.pick")}</span>
        </button>
        {!invalid && difference !== 0n && (
          <p className={clsx("flex items-baseline justify-between rounded-md px-4 py-3 text-lg font-semibold", due > 0n ? "bg-khata-soft text-khata" : "bg-green-soft text-green-deep")}>
            <span>{t(due > 0n ? "pos.due" : "pos.change")}</span><span className="num text-2xl">{money(fromPaisa(due > 0n ? due : difference))}</span>
          </p>
        )}
        {due > 0n && customer && <DateField label={t("pos.due_date")} value={dueDate} onChange={setDueDate} days={[7, 15, 30]} />}
        <ErrorNote error={save.error} />
        <Button type="submit" look="primary" className="min-h-14 w-full text-xl" busy={save.isPending} disabled={invalid || tooMuchDigital}>
          {t(due === 0n ? "pos.finish" : customer ? "pos.finish.due" : "pos.customer.pick")}
        </Button>
      </form>
    </Dialog>
  );
}

function CustomerPicker({ onPick, onClose }: { onPick: (customer: Party | null) => void; onClose: () => void }) {
  const { t, money } = useI18n();
  const { me, shop, can } = useSession();
  const [search, setSearch] = useState("");
  const [adding, setAdding] = useState(false);
  const query = useDeferredValue(search.trim());
  const list = useQuery({ queryKey: ["customer", "pick", query], queryFn: () => tillCustomers(me.id, shop.id, query), placeholderData: (previous) => previous });
  if (adding) return <PartyForm kind="customer" name={/\d/.test(search) ? "" : search.trim()} onClose={() => setAdding(false)} onSaved={onPick} />;
  return (
    <Dialog title={t("pos.customer.pick")} onClose={onClose}>
      <SearchBox value={search} onChange={setSearch} placeholder={t("pos.customer.find")} />
      <ErrorNote error={list.error} />
      <ul className="mt-3 divide-y divide-line border-y border-line">
        <li><button type="button" className="min-h-12 w-full text-left text-ink-2 hover:bg-sunk" onClick={() => onPick(null)}>{t("common.walkin")}</button></li>
        {list.data?.data.map((c) => (
          <li key={c.id}>
            <button type="button" className="flex min-h-14 w-full items-center justify-between gap-3 text-left hover:bg-sunk" onClick={() => onPick(c)}>
              <span className="min-w-0"><span className="block truncate font-medium">{c.name}</span><span className="num text-sm text-ink-2">{c.phone}</span></span>
              {!isZero(c.balance) && <span className={clsx("num font-semibold", c.balance.startsWith("-") ? "text-green" : "text-khata")}>{money(c.balance)}</span>}
            </button>
          </li>
        ))}
      </ul>
      {can("manage_customers") && <Button className="mt-4 w-full" onClick={() => setAdding(true)}>{search.trim() && !/\d/.test(search) ? t("pos.customer.new", { name: search.trim() }) : t("customer.add")}</Button>}
    </Dialog>
  );
}
