import { useQuery } from "@tanstack/react-query";
import * as Haptics from "expo-haptics";
import ArrowRight from "lucide-react-native/icons/arrow-right";
import Plus from "lucide-react-native/icons/plus";
import { useMemo, useRef, useState } from "react";
import { FlatList, Pressable, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { Product } from "@web/api";
import { compareQuantity, fromPaisa, isZero, paisa, parseNumber } from "@web/money";
import { addProduct, amountOf, sums, typedProduct } from "../cart";
import { useEdges } from "../glass";
import { useI18n } from "../i18n";
import { useGo } from "../nav";
import { ScanButton } from "../scanner";
import { newClientId, useQueue, useSession } from "../session";
import { Sheet } from "../sheet";
import { radius, useTheme } from "../theme";
import { useTill } from "../till-cart";
import { tillCategories, tillProducts } from "../till";
import { Button, Choice, Empty, ErrorNote, Field, Group, LoadError, Loading, NumberField, Row, SearchBox, Txt, usePanel, useSettled, useToast } from "../ui";

export const cleanSerial = (text: string) => text.replace(/\s+/g, "").toUpperCase();
/** A name typed in full also finds one product. Only a code that is part of no name is a serial number. */
const looksLikeSerial = (code: string) => /\d/.test(code) && !/\s/.test(code) && code.length >= 5;
/** In the order the sizes were written, since IDs grow with time. */
const bySize = (group: Product[]) => [...group].sort((a, b) => (a.id < b.id ? -1 : 1));

/** Sizes of one product share a tile. Lists copied before sizes existed have no product ID. */
function tiles(products: Product[]): Product[][] {
  const groups = new Map<string, Product[]>();
  for (const product of products) {
    const key = product.product_id || product.id;
    groups.set(key, [...(groups.get(key) ?? []), product]);
  }
  return [...groups.values()];
}

/** The till: tap or scan goods, then open the bill at the bottom. */
export function SellScreen() {
  const { t, o, money, quantity, unit } = useI18n();
  const { c } = useTheme();
  const { can, place } = useSession();
  const { cart, change } = useTill();
  const go = useGo();
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const { bottom } = useEdges();
  const panel = usePanel();
  const { width } = useWindowDimensions();
  const columns = Math.max(2, Math.floor(width / 190));
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const [sizes, setSizes] = useState<Product | null>(null);
  const [typing, setTyping] = useState(false);
  const [scanned, setScanned] = useState<string>();
  const latest = useRef("");
  const query = useSettled(search);
  const waiting = useQueue().filter((sale) => sale.state === "pending").length;
  const products = useQuery({ queryKey: ["products", "till", query, category, waiting], queryFn: () => tillProducts(place, query, category), placeholderData: (previous) => previous });
  const categories = useQuery({ queryKey: ["categories"], queryFn: () => tillCategories(place) });
  const groups = useMemo(() => tiles(products.data?.data ?? []), [products.data]);
  const { total } = sums(cart);

  const pick = (product: Product, serial?: string) => {
    void Haptics.selectionAsync().catch(() => {});
    change((now) => ({ lines: addProduct(now.lines, product, serial) }));
  };
  const pickCode = async (code: string) => {
    latest.current = code;
    let found;
    try { found = await tillProducts(place, code, "", 2); } catch { return setScanned(t("error.server")); }
    const exact = found.data.find((p) => p.barcode === code || p.sku === code) ?? (found.data.length === 1 ? found.data[0] : null);
    if (exact) pick(exact, exact.tracks_serials && exact.barcode !== code && exact.sku !== code && looksLikeSerial(code) ? cleanSerial(code) : undefined);
    if (latest.current === code) setScanned(exact ? t("pos.scan.added", { name: exact.name }) : t(found.data.length ? "size.many" : "pos.barcode_missing"));
    return exact;
  };
  /** A Bluetooth or USB scanner types the code and presses Enter, faster than the list can refresh. */
  const submit = async () => {
    const code = search.trim();
    if (!code) return;
    const exact = await pickCode(code);
    if (exact) setSearch(""); else if (groups.length === 0) toast(t("pos.barcode_missing"));
  };

  return (
    <View style={{ flex: 1, paddingTop: insets.top }}>
      <View style={{ paddingTop: 12, gap: 12, paddingBottom: 12 }}>
        <View style={{ flexDirection: "row", gap: 8, paddingHorizontal: 12 }}>
          <SearchBox value={search} onChange={setSearch} onSubmit={() => void submit()} placeholder={t("pos.search")} style={{ flex: 1 }} />
          <ScanButton stay message={scanned} onCode={(code) => void pickCode(code)} />
          <Pressable accessibilityRole="button" accessibilityLabel={t("pos.amount")} android_ripple={{ color: c.ripple }} onPress={() => setTyping(true)} style={{ width: 54, height: 54, borderRadius: radius.md, borderWidth: 1.5, borderColor: c.lineStrong, overflow: "hidden", alignItems: "center", justifyContent: "center", backgroundColor: c.sheet }}><Txt size="figure" w="semibold">৳</Txt></Pressable>
        </View>
        {!!categories.data?.length && <Choice slide value={category} onChange={setCategory} options={[{ value: "", label: t("common.all") }, ...categories.data.map((k) => ({ value: k.id, label: k.name }))]} />}
      </View>
      {products.error ? <LoadError error={products.error} retry={() => products.refetch()} /> : !products.data ? <Loading /> : (
        <FlatList key={columns} style={{ flex: 1 }} numColumns={columns} data={groups} keyExtractor={(group) => group[0].id} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" contentContainerStyle={{ paddingHorizontal: 7, paddingBottom: bottom + (cart.lines.length > 0 ? 64 : 0) }} initialNumToRender={12} windowSize={7}
          ListEmptyComponent={products.data.meta.total === 0 && !query && !category
            ? <Empty title={t("pos.no_products")} hint={t("pos.no_products.hint")}>{can("manage_products") && <Button look="primary" label={t("product.add")} onPress={() => go.navigate("ProductForm")} />}</Empty>
            : <Empty title={t("common.nothing")} hint={t("common.nothing.hint")} />}
          renderItem={({ item: group }) => {
            const product = group[0];
            const prices = group.map((p) => paisa(p.sale_price)).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
            const chosen = group.length > 1 ? cart.lines.filter((l) => group.some((p) => p.id === l.product.id)).length : 0;
            const line = group.length === 1 ? cart.lines.find((l) => l.product.id === product.id) : undefined;
            const badge = line ? quantity(amountOf(line)) : chosen ? quantity(String(chosen)) : null;
            const out = compareQuantity(product.stock, "0") <= 0;
            const low = !isZero(product.min_stock) && compareQuantity(product.stock, product.min_stock) <= 0;
            return (
              <View style={{ width: `${100 / columns}%`, padding: 5 }}>
              <View style={[panel, { flex: 1, borderRadius: 16, overflow: "hidden" }, badge !== null && { backgroundColor: c.brandSoft, borderColor: c.brandSoft }]}>
              <Pressable accessibilityRole="button" android_ripple={{ color: c.ripple }} onPress={() => (group.length > 1 ? setSizes(product) : pick(product))}
                style={{ flex: 1, minHeight: 118, padding: 13, justifyContent: "space-between", gap: 8 }}>
                <View>
                  <Txt w="semibold" numberOfLines={2}>{group.length > 1 ? product.base_name : product.name}</Txt>
                  {group.length > 1 ? <Txt size="small" tone="ink3" numberOfLines={1}>{bySize(group).map((p) => p.label).filter(Boolean).join(", ")}</Txt>
                    : <Txt size="small" w={out || low ? "medium" : "regular"} tone={out ? "khata" : low ? "amber" : "ink3"} numberOfLines={1}>{out ? t("pos.out") : t("pos.left", { stock: quantity(product.stock), unit: unit(product.unit) })}</Txt>}
                </View>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                  <Txt num size={prices[0] === prices.at(-1) ? "title" : "large"} w="bold" numberOfLines={1} adjustsFontSizeToFit style={{ flex: 1 }}>{money(fromPaisa(prices[0]))}{prices[0] !== prices.at(-1) && `–${money(fromPaisa(prices.at(-1)!))}`}</Txt>
                  {badge ? <View style={{ minWidth: 34, height: 34, borderRadius: 10, paddingHorizontal: 8, backgroundColor: c.brand, alignItems: "center", justifyContent: "center" }}><Txt num w="bold" tone="onBrand">{badge}</Txt></View>
                    : <View style={{ width: 34, height: 34, borderRadius: 10, backgroundColor: c.brandSoft, alignItems: "center", justifyContent: "center" }}><Plus size={20} color={c.brandInk} /></View>}
                </View>
              </Pressable>
              </View>
              </View>
            );
          }} />
      )}
      {cart.lines.length > 0 && (
        <View style={{ position: "absolute", left: 12, right: 12, bottom: bottom - 10, borderRadius: radius.lg, backgroundColor: c.brand, boxShadow: "0 12px 24px -10px rgba(168,64,0,0.7)" }}>
          <Pressable accessibilityRole="button" testID="open-bill" android_ripple={{ color: "#17191c22" }} onPress={() => go.navigate("Bill")} style={{ flexDirection: "row", alignItems: "center", gap: 12, minHeight: 60, paddingLeft: 18, paddingRight: 18, borderRadius: radius.lg, overflow: "hidden" }}>
            <View style={{ flex: 1 }}>
              <Txt num size="title" w="bold" tone="onBrand" style={{ lineHeight: 27 }}>{money(fromPaisa(total < 0n ? 0n : total))}</Txt>
              <Txt size="small" tone="onBrand">{t("pos.items", { count: cart.lines.length })}</Txt>
            </View>
            <Txt size="large" w="bold" tone="onBrand">{o("bill.open")}</Txt><ArrowRight size={20} color={c.onBrand} />
          </Pressable>
        </View>
      )}
      {sizes && <SizeSheet product={sizes} onClose={() => setSizes(null)} onPick={(product) => { pick(product); setSizes(null); }} />}
      {typing && <AmountSheet onClose={() => setTyping(false)} onAdd={(name, price) => { change((now) => ({ lines: [...now.lines, { product: typedProduct(newClientId(), name, price), quantity: "1", typed: true }] })); setTyping(false); }} />}
    </View>
  );
}

/** Asks for the sizes again, because the list on screen may show only the popular ones. */
function SizeSheet({ product, onPick, onClose }: { product: Product; onPick: (product: Product) => void; onClose: () => void }) {
  const { t, money, quantity, unit } = useI18n();
  const { place } = useSession();
  const { cart } = useTill();
  const { c } = useTheme();
  const sizes = useQuery({ queryKey: ["products", "sizes", product.product_id], queryFn: () => tillProducts(place, product.base_name, "", 200).then((r) => r.data.filter((p) => p.product_id === product.product_id)) });
  return (
    <Sheet title={product.base_name} onClose={onClose}>
      {sizes.error ? <ErrorNote error={sizes.error} /> : !sizes.data ? <Loading /> : (
        <Group style={{ marginHorizontal: 0 }}>
          {bySize(sizes.data).map((size, i) => {
            const out = compareQuantity(size.stock, "0") <= 0;
            return (
              <Row key={size.id} last={i === sizes.data.length - 1} onPress={() => onPick(size)} style={cart.lines.some((l) => l.product.id === size.id) && { backgroundColor: c.brandSoft }}>
                <View style={{ flex: 1 }}><Txt size="large" w="semibold">{size.label ?? size.name}</Txt><Txt size="small" tone={out ? "khata" : "ink2"}>{out ? t("pos.out") : t("pos.left", { stock: quantity(size.stock), unit: unit(size.unit) })}</Txt></View>
                <Txt num size="large" w="semibold">{money(size.sale_price)}</Txt>
              </Row>
            );
          })}
        </Group>
      )}
    </Sheet>
  );
}

/** For small things that are not worth adding as products. */
function AmountSheet({ onAdd, onClose }: { onAdd: (name: string, price: string) => void; onClose: () => void }) {
  const { t } = useI18n();
  const [amount, setAmount] = useState("");
  const [name, setName] = useState("");
  const price = parseNumber(amount);
  return (
    <Sheet title={t("pos.amount")} onClose={onClose}>
      <NumberField big autoFocus label={t("common.amount")} value={amount} onChange={setAmount} />
      <Field optional label={t("pos.amount.name")} value={name} onChange={setName} maxLength={160} hint={t("pos.amount.hint")} />
      <Button large look="primary" label={t("pos.amount.add")} disabled={!price || isZero(price)} onPress={() => onAdd(name.trim() || t("pos.amount.default"), price!)} />
    </Sheet>
  );
}
