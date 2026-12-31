"use client";

import clsx from "clsx";
import { useQuery } from "@tanstack/react-query";
import { Minus, Plus, ScanBarcode, UserRound, X } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useDeferredValue, useEffect, useRef, useState } from "react";
import { PartyForm } from "@/components/party";
import { QuoteForm, type Quote } from "@/components/quotes";
import { useToast } from "@/components/providers";
import { Scanner, useCanScan } from "@/components/scanner";
import { cleanSerial, SerialEntry } from "@/components/serials";
import { Button, buttonClass, Choice, DateField, Dialog, Empty, ErrorNote, Loading, LoadError, NumberField, SearchBox, SelectField, TextField, useMethodOptions } from "@/components/ui";
import { api, ApiError, failedJustNow, isUnreachable, type Method, type Page, type Party, type Product, type Sale } from "@/lib/api";
import { dhakaDate } from "@/lib/date";
import { useI18n } from "@/lib/i18n";
import { addMonths, monthlyParts } from "@/lib/instalments";
import { addQuantity, compareQuantity, fromPaisa, isZero, lineTotal, paisa, parseNumber, trimQuantity } from "@/lib/money";
import { useQueue } from "@/lib/offline/hooks";
import { draftCustomer, localSale } from "@/lib/offline/local";
import type { SaleBody } from "@/lib/offline/store";
import { enqueue } from "@/lib/offline/sync";
import { tillCategories, tillCopy, tillCustomers, tillProducts, tillSellers } from "@/lib/offline/till";
import { newClientId, useSave, useSession } from "@/lib/session";
import { settle } from "@/lib/touched";

/** A line typed as an amount has a product that exists only on this bill. */
type CartLine = { product: Product; quantity: string; typed?: boolean; serials?: string[] };
const typedProduct = (name: string, price: string): Product => ({
  id: newClientId(), product_id: "", base_name: name, label: null, tracks_expiry: false, tracks_serials: false, warranty_months: null, name, name_alt: null, unit: "pc", is_active: true, category: null, sku: null, barcode: null, sale_price: price, wholesale_price: null, min_stock: "0", stock: "0",
});

/** What a quotation puts on the bill: its goods at the promised prices, for the same customer. */
type Start = { quote: Quote; cart: CartLine[]; customer: Party | null };
async function fromQuote(id: string): Promise<Start> {
  const { data: quote } = await api<{ data: Quote }>("GET", `quotes/${id}`);
  const cart = await Promise.all(quote.items.map(async (item): Promise<CartLine> => {
    const quantity = trimQuantity(item.quantity);
    if (!item.variant_id) return { product: { ...typedProduct(item.name, item.unit_price), unit: item.unit }, quantity, typed: true };
    const { data: product } = await api<{ data: Product }>("GET", `products/${item.variant_id}`);
    return { product: { ...product, sale_price: item.unit_price }, quantity, serials: [] };
  }));
  const customer = quote.customer_id ? await api<Page<unknown, { party: Party }>>("GET", `customers/${quote.customer_id}`).then((r) => r.meta.party)
    : quote.customer && quote.phone ? draftCustomer({ name: quote.customer, phone: quote.phone }) : null;
  return { quote, cart, customer };
}

export default function PosPage() {
  return <Suspense fallback={<Loading />}><Pos /></Suspense>;
}

function Pos() {
  const { t } = useI18n();
  const params = useSearchParams();
  // Read once: the address is cleaned after the sale, while its result is still on screen.
  const [quoteId] = useState(() => params.get("quote"));
  const start = useQuery({ queryKey: ["quotes", quoteId, "till"], enabled: !!quoteId, staleTime: Infinity, queryFn: () => fromQuote(quoteId!) });
  const [ready, setReady] = useState<Start | null>(null);
  if (start.data && !ready) setReady(start.data);
  if (!quoteId) return <Till />;
  if (ready) return ready.quote.status === "open" ? <Till start={ready} /> : <Empty title={t(`quote.${ready.quote.status}`)} hint={t("quote.not_open")}><Link href={`/quotes/view?id=${quoteId}`} className={buttonClass("primary")}>{t("quote.one")} {ready.quote.number}</Link></Empty>;
  return start.error ? <LoadError error={start.error} retry={() => start.refetch()} /> : <Loading />;
}

function Till({ start }: { start?: Start }) {
  const { t, money, count } = useI18n();
  const toast = useToast();
  const [typing, setTyping] = useState(false);
  const [quote, setQuote] = useState(start?.quote ?? null);
  const [cart, setCart] = useState<CartLine[]>(start?.cart ?? []);
  const [clientId, setClientId] = useState(newClientId);
  const [discount, setDiscount] = useState(start && !isZero(start.quote.discount) ? start.quote.discount.replace(/\.00$/, "") : "");
  const [customer, setCustomer] = useState<Party | null>(start?.customer ?? null);
  const [stage, setStage] = useState<"pick" | "bill" | "pay" | "quote">("pick");
  const [done, setDone] = useState<Sale | null>(null);

  const subtotal = cart.reduce((sum, line) => sum + lineTotal(line.product.sale_price, parseNumber(line.quantity, 3) ?? "0"), 0n);
  const discountValue = discount === "" ? "0" : parseNumber(discount);
  const total = subtotal - paisa(discountValue ?? "0");
  const ready = cart.length > 0 && total >= 0n && discountValue !== null && cart.every((line) => { const q = parseNumber(line.quantity, 3); return q !== null && !isZero(q) && serialsFit(line); });

  /** A phone found by its IMEI brings that number along. Scanning the same one twice changes nothing. */
  const add = (product: Product, serial?: string) => {
    navigator.vibrate?.(8);
    setCart((lines) => {
      const line = lines.find((l) => l.product.id === product.id);
      if (!line) return [...lines, { product, quantity: "1", serials: serial ? [serial] : [] }];
      const serials = line.serials ?? [];
      if (serial && serials.includes(serial)) return lines;
      // The number may belong to a piece that is already counted on the bill.
      const counted = !!serial && compareQuantity(parseNumber(line.quantity, 3) ?? "0", String(serials.length)) > 0;
      const quantity = counted ? line.quantity : addQuantity(parseNumber(line.quantity, 3) ?? "0", 1);
      return lines.map((l) => (l === line ? { ...l, quantity, serials: serial ? [...serials, serial] : serials } : l));
    });
  };
  const reset = () => { if (quote) { setQuote(null); window.history.replaceState(null, "", "/pos"); } setCart([]); setDiscount(""); setCustomer(null); setClientId(newClientId()); setStage("pick"); };
  // Between two bills nothing is lost if the app moves to a new version.
  const between = cart.length === 0 && !done && !customer && discount === "" && stage === "pick";
  useEffect(() => { if (between) settle(); }, [between]);

  const bill = (
    <Bill {...{ cart, setCart, discount, setDiscount, subtotal, total, ready }} quote={quote?.number} onClear={reset} onPay={() => setStage("pay")} onQuote={() => setStage("quote")} />
  );

  return (
    <div className="lg:grid lg:h-[calc(100dvh-var(--bar,0px))] lg:grid-cols-[minmax(0,1fr)_25rem] lg:-mb-10 lg:overflow-hidden">
      <Picker onPick={add} cart={cart} onType={() => setTyping(true)} onMissing={() => toast(t("pos.barcode_missing"))} />
      <section aria-label={t("pos.cart")} className="glass mr-8 mb-4 hidden min-h-0 flex-col overflow-hidden rounded-lg lg:flex">{bill}</section>

      {cart.length > 0 && (
        <button type="button" onClick={() => setStage("bill")} className="tabs fixed inset-x-3 bottom-[calc(5.6rem+var(--bottom))] z-20 flex min-h-14 items-center justify-between rounded-lg bg-brand shadow-[0_12px_24px_-10px_rgb(168_64_0/0.7)] px-4 text-lg font-semibold text-on-brand lg:hidden">
          <span>{t("pos.cart")}, {t("pos.items", { count: cart.length })}</span><span className="num">{money(fromPaisa(total < 0n ? 0n : total))}</span>
        </button>
      )}
      {stage === "bill" && <Dialog title={t("pos.cart")} onClose={() => setStage("pick")}><div className="-m-5 flex max-h-[calc(var(--sheet)-3.8rem)] flex-col">{bill}</div></Dialog>}
      {stage === "pay" && (
        <Payment {...{ total, customer, setCustomer, clientId, cart }} quoteId={quote?.id} discount={discountValue ?? "0"} onClose={() => setStage("pick")}
          onPriceChange={(id, price) => setCart((lines) => lines.map((l) => (l.product.id === id ? { ...l, product: { ...l.product, sale_price: price } } : l)))}
          onDone={(sale) => { setDone(sale); reset(); }} />
      )}
      {stage === "quote" && <QuoteForm lines={cart} discount={discountValue ?? "0"} customer={customer} onClose={() => setStage("pick")} onSaved={reset} />}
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

/** Pieces with their own number need one number each. */
const serialsFit = ({ product, quantity, serials = [] }: CartLine) => !product.tracks_serials || compareQuantity(parseNumber(quantity, 3) ?? "0", String(serials.length)) === 0;

/** Sizes of one product share a tile. Lists copied before sizes existed have no product ID. */
function tiles(products: Product[]): Product[][] {
  const groups = new Map<string, Product[]>();
  for (const product of products) {
    const key = product.product_id || product.id;
    groups.set(key, [...(groups.get(key) ?? []), product]);
  }
  return [...groups.values()];
}

function Picker({ onPick, cart, onMissing, onType }: { onPick: (product: Product, serial?: string) => void; cart: CartLine[]; onMissing: () => void; onType: () => void }) {
  const { t, money, quantity, unit } = useI18n();
  const { can, place } = useSession();
  const toast = useToast();
  const [scanning, setScanning] = useState(false);
  const [sizes, setSizes] = useState<Product | null>(null);
  const mayScan = useCanScan();
  const waiting = useQueue().filter((sale) => sale.state === "pending").length;
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const input = useRef<HTMLFormElement>(null);
  const query = useDeferredValue(search.trim());
  const products = useQuery({ queryKey: ["products", "pos", query, category, waiting], queryFn: () => tillProducts(place, query, category), placeholderData: (previous) => previous });
  const categories = useQuery({ queryKey: ["categories"], queryFn: () => tillCategories(place) });

  const pickCode = async (code: string) => {
    const found = await tillProducts(place, code, "", 2).catch(() => null);
    const exact = found?.data.find((p) => p.barcode === code || p.sku === code) ?? (found?.data.length === 1 ? found.data[0] : null);
    if (exact) onPick(exact, exact.tracks_serials && exact.barcode !== code && exact.sku !== code && isSerial(code) ? cleanSerial(code) : undefined); else if (found && found.data.length === 0) onMissing();
    return exact ?? null;
  };
  // A name typed in full also finds one product. Only a code that is part of no name is a serial number.
  const isSerial = (code: string) => /\d/.test(code) && !/\s/.test(code) && code.length >= 5;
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
      <div className="sticky top-0 z-10 space-y-2.5 bg-page/75 px-3 py-2.5 backdrop-blur-xl lg:static lg:bg-transparent lg:px-8 lg:pt-0 lg:backdrop-blur-none">
        <div className="flex gap-2">
        <form ref={input} className="min-w-0 flex-1 [&_input]:min-h-12 [&_input]:max-w-none [&_input]:text-lg" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
          <SearchBox value={search} onChange={setSearch} placeholder={t("pos.search")} />
        </form>
        {mayScan && <Button aria-label={t("pos.scan")} title={t("pos.scan")} className="min-h-12 px-3" onClick={() => setScanning(true)}><ScanBarcode size={22} aria-hidden /></Button>}
        <Button aria-label={t("pos.amount")} className="min-h-12 shrink-0 px-3" onClick={onType}><span className="sm:hidden">{t("pos.amount.short")}</span><span className="max-sm:hidden">{t("pos.amount")}</span></Button>
        </div>
        {!!categories.data?.length && (
          <div className="-mx-3 flex gap-1.5 overflow-x-auto px-3 [scrollbar-width:none]">
            {[{ id: "", name: t("common.all") }, ...categories.data].map((c) => (
              <button key={c.id} type="button" aria-pressed={category === c.id} onClick={() => setCategory(c.id)}
                className={clsx("min-h-10 shrink-0 rounded-md px-3 font-medium", category === c.id ? "bg-ink text-page" : "bg-(--panel) text-ink-2 hover:bg-sheet hover:text-ink")}>{c.name}</button>
            ))}
          </div>
        )}
      </div>
      {sizes && <SizePicker product={sizes} cart={cart} onClose={() => setSizes(null)} onPick={(product) => { onPick(product); setSizes(null); }} />}
      {scanning && <Scanner onClose={() => setScanning(false)} onCode={async (code) => { const product = await pickCode(code); if (product) toast(t("pos.scan.added", { name: product.name })); }} />}
      <div className="min-h-0 flex-1 overflow-y-auto pb-20 lg:pb-4">
        {products.error ? <LoadError error={products.error} retry={() => products.refetch()} /> : !products.data ? <Loading /> : blank ? (
          <Empty title={t("pos.no_products")} hint={t("pos.no_products.hint")}>{can("manage_products") && <Link href="/products?add=1" className={buttonClass("primary")}>{t("product.add")}</Link>}</Empty>
        ) : products.data.data.length === 0 ? <Empty title={t("common.nothing")} hint={t("common.nothing.hint")} /> : (
          <ul className="grid grid-cols-2 gap-2 px-3 pt-1 sm:grid-cols-3 lg:gap-2.5 lg:px-8 xl:grid-cols-4 2xl:grid-cols-5">
            {tiles(products.data.data).map((group) => {
              const product = group[0];
              if (group.length > 1) return <SizeTile key={product.product_id} group={group} cart={cart} onOpen={() => setSizes(product)} />;
              const inCart = cart.find((l) => l.product.id === product.id);
              const out = compareQuantity(product.stock, "0") <= 0;
              const low = !isZero(product.min_stock) && compareQuantity(product.stock, product.min_stock) <= 0;
              return (
                <li key={product.id} className={tile}>
                  <button type="button" onClick={() => onPick(product)} className={tileClass(!!inCart)}>
                    <span className="flex items-start justify-between gap-2">
                      <span className="line-clamp-2 leading-snug font-medium">{product.name}</span>
                      {inCart && <span className="num rounded-sm bg-brand px-1.5 font-semibold text-on-brand">{quantity(parseNumber(inCart.quantity, 3) ?? "0")}</span>}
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

/** In the order the sizes were written, since IDs grow with time. */
const bySize = (group: Product[]) => [...group].sort((a, b) => (a.id < b.id ? -1 : 1));
const tile = "overflow-hidden rounded-md border border-(--panel-edge) bg-(--panel) shadow-(--panel-shadow)";
const tileClass = (chosen: boolean) => clsx("flex h-full min-h-28 w-full flex-col justify-between p-3 text-left hover:bg-sheet active:bg-brand-soft", chosen && "bg-brand-soft");

function SizeTile({ group, cart, onOpen }: { group: Product[]; cart: CartLine[]; onOpen: () => void }) {
  const { money, count } = useI18n();
  const prices = group.map((p) => paisa(p.sale_price)).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const chosen = cart.filter((l) => l.product.product_id === group[0].product_id).length;
  return (
    <li className={tile}>
      <button type="button" aria-haspopup="dialog" onClick={onOpen} className={tileClass(chosen > 0)}>
        <span className="flex items-start justify-between gap-2">
          <span className="line-clamp-2 leading-snug font-medium">{group[0].base_name}</span>
          {chosen > 0 && <span className="num rounded-sm bg-brand px-1.5 font-semibold text-on-brand">{count(chosen)}</span>}
        </span>
        <span>
          <span className="num block text-xl font-semibold">{money(fromPaisa(prices[0]))}{prices[0] !== prices.at(-1) && `–${money(fromPaisa(prices.at(-1)!))}`}</span>
          <span className="block truncate text-sm text-ink-2">{bySize(group).map((p) => p.label).filter(Boolean).join(", ")}</span>
        </span>
      </button>
    </li>
  );
}

/** Asks for the size again, because the list on screen may show only the popular ones. */
function SizePicker({ product, cart, onPick, onClose }: { product: Product; cart: CartLine[]; onPick: (product: Product) => void; onClose: () => void }) {
  const { t, money, quantity, unit } = useI18n();
  const { place } = useSession();
  const sizes = useQuery({ queryKey: ["products", "sizes", product.product_id], queryFn: () => tillProducts(place, product.base_name, "", 200).then((r) => r.data.filter((p) => p.product_id === product.product_id)) });
  return (
    <Dialog title={product.base_name} onClose={onClose}>
      <h3 className="mb-2 text-ink-2">{t("size.pick")}</h3>
      {sizes.error ? <ErrorNote error={sizes.error} /> : !sizes.data ? <Loading rows={3} /> : (
        <ul className="divide-y divide-line border-y border-line">
          {bySize(sizes.data).map((size) => {
            const out = compareQuantity(size.stock, "0") <= 0;
            const line = cart.find((l) => l.product.id === size.id);
            return (
              <li key={size.id}>
                <button type="button" onClick={() => onPick(size)} className={clsx("flex min-h-14 w-full items-center justify-between gap-3 px-2 text-left hover:bg-sunk", line && "bg-brand-soft")}>
                  <span><span className="text-lg font-semibold">{size.label ?? size.name}</span><span className={clsx("ml-3 text-sm", out ? "font-medium text-khata" : "text-ink-2")}>{out ? t("pos.out") : t("pos.left", { stock: quantity(size.stock), unit: unit(size.unit) })}</span></span>
                  <span className="num text-lg font-semibold">{money(size.sale_price)}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </Dialog>
  );
}

function Bill({ cart, setCart, discount, setDiscount, subtotal, total, ready, quote, onClear, onPay, onQuote }: {
  cart: CartLine[]; setCart: (update: (lines: CartLine[]) => CartLine[]) => void; discount: string; setDiscount: (v: string) => void;
  subtotal: bigint; total: bigint; ready: boolean; quote?: string; onClear: () => void; onPay: () => void; onQuote: () => void;
}) {
  const { t, money, unit } = useI18n();
  const setQuantity = (id: string, quantity: string) => setCart((lines) => lines.map((l) => (l.product.id === id ? { ...l, quantity } : l)));
  const setSerials = (id: string, serials: string[]) => setCart((lines) => lines.map((l) => (l.product.id !== id ? l : { ...l, serials, quantity: compareQuantity(String(serials.length), parseNumber(l.quantity, 3) ?? "0") > 0 ? String(serials.length) : l.quantity })));
  const remove = (id: string) => setCart((lines) => lines.filter((l) => l.product.id !== id));
  const step = "grid size-11 place-items-center hover:bg-sunk";

  return (
    <>
      <div className="hidden items-center justify-between border-b border-line px-4 py-3 lg:flex">
        <h2 className="text-lg font-semibold">{t("pos.cart")}</h2>
        {cart.length > 0 && <button type="button" onClick={onClear} className="text-ink-2 underline underline-offset-4">{t("pos.clear")}</button>}
      </div>
      {quote && <p className="border-b border-line bg-brand-soft px-4 py-2 text-brand-ink">{t("quote.on_bill", { number: quote })}</p>}
      <ul className="min-h-24 flex-1 divide-y divide-line overflow-y-auto">
        {cart.length === 0 && <li className="px-4 py-8 text-ink-2">{t("pos.empty")}</li>}
        {cart.map(({ product, quantity, serials }) => (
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
            {product.tracks_serials && <LineSerials product={product} quantity={quantity} value={serials ?? []} onChange={(next) => setSerials(product.id, next)} />}
          </li>
        ))}
      </ul>
      {cart.length > 0 && (
        <div className="space-y-3 border-t border-line-strong p-4">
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
          {!quote && <button type="button" disabled={!ready} onClick={onQuote} className="min-h-9 w-full font-medium text-brand-ink underline underline-offset-4 disabled:opacity-50">{t("quote.make")}</button>}
        </div>
      )}
    </>
  );
}

function LineSerials({ product, quantity, value, onChange }: { product: Product; quantity: string; value: string[]; onChange: (serials: string[]) => void }) {
  // Offline there is no list to choose from, and typing the number still works.
  const known = useQuery({ queryKey: ["products", product.id, "serials"], retry: false, queryFn: () => api<{ data: string[] }>("GET", `products/${product.id}/serials`, undefined, { timeout: 8_000 }).then((r) => r.data) });
  return <SerialEntry name={product.name} value={value} onChange={onChange} needed={Number(parseNumber(quantity, 3) ?? "0")} known={known.data} />;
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

function Payment({ total, cart, discount, customer, setCustomer, clientId, quoteId, onClose, onDone, onPriceChange }: {
  total: bigint; cart: CartLine[]; discount: string; customer: Party | null; setCustomer: (c: Party | null) => void; clientId: string; quoteId?: string;
  onClose: () => void; onDone: (sale: Sale) => void; onPriceChange: (variantId: string, price: string) => void;
}) {
  const { t, money, day } = useI18n();
  const methods = useMethodOptions();
  const exact = fromPaisa(total).replace(/\.00$/, "");
  const [method, setMethod] = useState<Method>("cash");
  const [amount, setAmount] = useState(exact);
  const [reference, setReference] = useState("");
  const [split, setSplit] = useState(false);
  const [cashPart, setCashPart] = useState("");
  const [picking, setPicking] = useState(false);
  const [dueDate, setDueDate] = useState(customer?.due_date ?? "");
  const [parts, setParts] = useState<string | null>(null);
  const [firstPart, setFirstPart] = useState(() => addMonths(dhakaDate(), 1));
  const { me, shop, place } = useSession();
  const sellers = useQuery({ queryKey: ["sellers"], queryFn: () => tillSellers(place) }).data ?? [];
  // Until someone is chosen, a sale belongs to the person at the till, if they earn a commission.
  const [chosenSeller, setSeller] = useState<string | null>(null);
  const seller = chosenSeller ?? sellers.find((s) => s.me)?.id ?? "";

  const first = amount === "" ? "0" : parseNumber(amount);
  const second = !split || cashPart === "" ? "0" : parseNumber(cashPart);
  const given = paisa(first ?? "0") + paisa(second ?? "0");
  const difference = given - total;
  const due = difference < 0n ? -difference : 0n;
  const invalid = first === null || second === null;
  const tooMuchDigital = method !== "cash" && paisa(first ?? "0") > total;

  const partCount = Number(parseNumber(parts ?? "", 0) ?? "0");
  const plan = parts !== null && due > 0n && customer && partCount >= 1 && partCount <= 60 && firstPart ? monthlyParts(due, partCount, firstPart) : [];
  const planned = parts !== null && due > 0n && !!customer;

  const body: SaleBody = {
    client_id: clientId, ...(sellers.length > 0 && { seller_id: seller || null }), ...(quoteId && { quote_id: quoteId }), customer_id: customer?.draft ? null : customer?.id ?? null, invoice_discount: discount,
    ...(customer?.draft && { new_customer: { name: customer.name, phone: customer.phone! } }),
    ...(due > 0n && dueDate && !planned && { due_date: dueDate }),
    ...(plan.length > 0 && { instalments: plan }),
    items: cart.map((l) => ({ variant_id: l.typed ? null : l.product.id, ...(l.typed && { name: l.product.name }), quantity: parseNumber(l.quantity, 3) ?? "0", unit_price: l.product.sale_price, ...(!!l.serials?.length && { serials: l.serials }) })),
    payments: [
      ...(isZero(first ?? "0") ? [] : [{ method, amount: first!, reference: method === "cash" ? null : reference || null }]),
      ...(isZero(second ?? "0") ? [] : [{ method: "cash", amount: second! }]),
    ],
  };
  const save = useSave(async (): Promise<{ data: Sale }> => {
    try {
      // The connection failed moments ago. The customer should not wait for it to fail again.
      if (failedJustNow()) throw new ApiError(0, "offline", "");
      return await api<{ data: Sale }>("POST", "sales", body, { timeout: 12_000 });
    } catch (error) {
      if (!isUnreachable(error)) throw error;
      // The answer may only be lost, so the same ID goes in the queue. The server records it once.
      const soldAt = new Date().toISOString();
      const copy = await tillCopy(place).catch(() => null);
      const names = new Map(cart.filter((l) => !l.typed).map((l) => [l.product.id, l.product]));
      const view = { ...localSale(body, soldAt, { me, shop, details: copy?.shop, customer, names }), seller: sellers.find((s) => s.id === seller)?.name };
      await enqueue({ id: clientId, ...place, soldAt, body: { ...body, offline: true, sold_at: soldAt }, view, state: "pending" });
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
          <span className="font-medium text-brand-ink">{t("pos.customer.pick")}</span>
        </button>
        {sellers.length > 0 && <SelectField label={t("pos.seller")} value={seller} onChange={change(setSeller)}><option value="">{t("pos.seller.none")}</option>{sellers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</SelectField>}
        {!invalid && difference !== 0n && (
          <p className={clsx("flex items-baseline justify-between rounded-md px-4 py-3 text-lg font-semibold", due > 0n ? "bg-khata-soft text-khata" : "bg-green-soft text-green-deep")}>
            <span>{t(due > 0n ? "pos.due" : "pos.change")}</span><span className="num text-2xl">{money(fromPaisa(due > 0n ? due : difference))}</span>
          </p>
        )}
        {due > 0n && customer && !planned && <DateField label={t("pos.due_date")} value={dueDate} onChange={setDueDate} days={[7, 15, 30]} />}
        {due > 0n && customer && !planned && <Button look="quiet" className="-ml-4" onClick={() => { setParts("3"); save.reset(); }}>{t("plan.start")}</Button>}
        {planned && (
          <section className="space-y-3 border-y border-line-strong py-4">
            <div className="grid grid-cols-2 gap-3">
              <NumberField decimals={0} label={t("plan.count")} value={parts!} onChange={change(setParts)} error={partCount > 0 && plan.length === 0 ? t("plan.too_many") : undefined} />
              <TextField type="date" label={t("plan.first")} value={firstPart} min={dhakaDate()} onChange={change(setFirstPart)} />
            </div>
            <p className="text-sm text-ink-2">{t("plan.each")}</p>
            <ol className="max-h-52 divide-y divide-line overflow-y-auto">{plan.map((part, i) => <li key={part.due_on} className="num flex justify-between py-1.5"><span>{t("plan.part", { number: i + 1 })}, {day(part.due_on)}</span><span className="font-semibold">{money(part.amount)}</span></li>)}</ol>
            <Button look="quiet" className="-ml-4" onClick={() => { setParts(null); save.reset(); }}>{t("plan.stop")}</Button>
          </section>
        )}
        <ErrorNote error={save.error} />
        <Button type="submit" look="primary" className="min-h-14 w-full text-xl" busy={save.isPending} disabled={invalid || tooMuchDigital || (planned && plan.length === 0)}>
          {t(due === 0n ? "pos.finish" : customer ? "pos.finish.due" : "pos.customer.pick")}
        </Button>
      </form>
    </Dialog>
  );
}

function CustomerPicker({ onPick, onClose }: { onPick: (customer: Party | null) => void; onClose: () => void }) {
  const { t, money } = useI18n();
  const { place, can } = useSession();
  const [search, setSearch] = useState("");
  const [adding, setAdding] = useState(false);
  const query = useDeferredValue(search.trim());
  const list = useQuery({ queryKey: ["customer", "pick", query], queryFn: () => tillCustomers(place, query), placeholderData: (previous) => previous });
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
