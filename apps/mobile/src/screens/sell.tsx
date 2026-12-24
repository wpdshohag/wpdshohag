import { useQuery } from "@tanstack/react-query";
import * as Haptics from "expo-haptics";
import { useMemo, useRef, useState } from "react";
import { FlatList, Pressable, StyleSheet, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { Product } from "@web/api";
import { compareQuantity, fromPaisa, isZero, paisa, parseNumber } from "@web/money";
import { addProduct, amountOf, sums, typedProduct } from "../cart";
import { useI18n } from "../i18n";
import { useGo } from "../nav";
import { ScanButton } from "../scanner";
import { newClientId, useQueue, useSession } from "../session";
import { Sheet } from "../sheet";
import { useTheme } from "../theme";
import { useTill } from "../till-cart";
import { tillCategories, tillProducts } from "../till";
import { Button, Choice, Empty, ErrorNote, Field, LoadError, Loading, NumberField, Row, SearchBox, Txt, useSettled, useToast } from "../ui";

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
  const { t, money, quantity, unit } = useI18n();
  const { c } = useTheme();
  const { can, place } = useSession();
  const { cart, change } = useTill();
  const go = useGo();
  const toast = useToast();
  const insets = useSafeAreaInsets();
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
    <View style={{ flex: 1, backgroundColor: c.page, paddingTop: insets.top }}>
      <View style={{ paddingTop: 8, gap: 10, paddingBottom: 10, borderBottomWidth: 1, borderColor: c.line }}>
        <View style={{ flexDirection: "row", gap: 8, paddingHorizontal: 12 }}>
          <SearchBox value={search} onChange={setSearch} onSubmit={() => void submit()} placeholder={t("pos.search")} style={{ flex: 1 }} />
          <ScanButton stay message={scanned} onCode={(code) => void pickCode(code)} />
          <Button label={t("pos.amount.short")} accessibilityLabel={t("pos.amount")} onPress={() => setTyping(true)} />
        </View>
        {!!categories.data?.length && <Choice slide value={category} onChange={setCategory} options={[{ value: "", label: t("common.all") }, ...categories.data.map((k) => ({ value: k.id, label: k.name }))]} />}
      </View>
      {products.error ? <LoadError error={products.error} retry={() => products.refetch()} /> : !products.data ? <Loading /> : (
        <FlatList key={columns} style={{ flex: 1 }} numColumns={columns} data={groups} keyExtractor={(group) => group[0].id} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" initialNumToRender={12} windowSize={7}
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
              <Pressable accessibilityRole="button" android_ripple={{ color: c.ripple }} onPress={() => (group.length > 1 ? setSizes(product) : pick(product))}
                style={{ width: `${100 / columns}%`, minHeight: 116, padding: 12, justifyContent: "space-between", backgroundColor: badge ? c.brandSoft : c.sheet, borderRightWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: c.lineStrong }}>
                <View style={{ flexDirection: "row", gap: 6 }}>
                  <Txt w="medium" numberOfLines={2} style={{ flex: 1 }}>{group.length > 1 ? product.base_name : product.name}</Txt>
                  {badge && <View style={{ backgroundColor: c.brand, borderRadius: 4, paddingHorizontal: 7, alignSelf: "flex-start" }}><Txt num w="bold" tone="onBrand">{badge}</Txt></View>}
                </View>
                <View>
                  <Txt num size="title" w="semibold">{money(fromPaisa(prices[0]))}{prices[0] !== prices.at(-1) && `–${money(fromPaisa(prices.at(-1)!))}`}</Txt>
                  {group.length > 1 ? <Txt size="small" tone="ink2" numberOfLines={1}>{bySize(group).map((p) => p.label).filter(Boolean).join(", ")}</Txt>
                    : <Txt size="small" w={out || low ? "medium" : "regular"} tone={out ? "khata" : low ? "amber" : "ink2"} numberOfLines={1}>{out ? t("pos.out") : t("pos.left", { stock: quantity(product.stock), unit: unit(product.unit) })}</Txt>}
                </View>
              </Pressable>
            );
          }} />
      )}
      {cart.lines.length > 0 && (
        <Pressable accessibilityRole="button" testID="open-bill" android_ripple={{ color: "#17191c33" }} onPress={() => go.navigate("Bill")} style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: 60, paddingHorizontal: 18, backgroundColor: c.brand }}>
          <Txt size="large" w="semibold" tone="onBrand">{t("pos.cart")}, {t("pos.items", { count: cart.lines.length })}</Txt>
          <Txt num size="title" w="bold" tone="onBrand">{money(fromPaisa(total < 0n ? 0n : total))}</Txt>
        </Pressable>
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
        <View style={{ marginHorizontal: -16, marginTop: -16 }}>
          {bySize(sizes.data).map((size) => {
            const out = compareQuantity(size.stock, "0") <= 0;
            return (
              <Row key={size.id} onPress={() => onPick(size)} style={cart.lines.some((l) => l.product.id === size.id) && { backgroundColor: c.brandSoft }}>
                <View style={{ flex: 1 }}><Txt size="large" w="semibold">{size.label ?? size.name}</Txt><Txt size="small" tone={out ? "khata" : "ink2"}>{out ? t("pos.out") : t("pos.left", { stock: quantity(size.stock), unit: unit(size.unit) })}</Txt></View>
                <Txt num size="large" w="semibold">{money(size.sale_price)}</Txt>
              </Row>
            );
          })}
        </View>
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
