import type { BottomTabScreenProps } from "@react-navigation/bottom-tabs";
import { useQuery } from "@tanstack/react-query";
import Plus from "lucide-react-native/icons/plus";
import { useLayoutEffect, useState } from "react";
import { ActivityIndicator, FlatList, Pressable, RefreshControl, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { Page as Rows, Product } from "@web/api";
import { compareQuantity, isZero, parseNumber, trimQuantity } from "@web/money";
import type { StringKey } from "@web/strings";
import { api } from "../api";
import { useEdges } from "../glass";
import { useI18n } from "../i18n";
import { useList } from "../list";
import { useGo, type Props, type Tabs } from "../nav";
import { ScanButton } from "../scanner";
import { useSave, useSession } from "../session";
import { radius, useTheme } from "../theme";
import { Avatar, Button, Choice, Empty, ErrorNote, Field, Group, Heading, IconButton, Line, LoadError, Loading, NumberField, Page, Row, SearchBox, Tag, Txt, useFieldError, usePanel, useSettled, useToast } from "../ui";

const UNITS = ["pc", "kg", "g", "litre", "metre", "packet", "dozen", "box", "sack"];
type Filter = "" | "low" | "inactive";

export function ProductsScreen({ route, navigation }: BottomTabScreenProps<Tabs, "Products">) {
  const { t, money, quantity, unit } = useI18n();
  const { c } = useTheme();
  const { can } = useSession();
  const go = useGo();
  const insets = useSafeAreaInsets();
  const { bottom } = useEdges();
  const [search, setSearch] = useState("");
  const [stopped, setStopped] = useState(false);
  const query = useSettled(search);
  const filter: Filter = route.params?.filter ?? (stopped ? "inactive" : "");
  const { query: list, rows, meta, more, pulled, pull } = useList<Product>(["products", "list"], "products", { search: query, filter });
  const blank = meta?.total === 0 && !query && !filter;
  return (
    <View style={{ flex: 1, paddingTop: insets.top }}>
      <View style={{ flexDirection: "row", alignItems: "center", paddingLeft: 16, paddingRight: 12, paddingTop: 12 }}>
        <Txt accessibilityRole="header" size="figure" w="bold" style={{ flex: 1 }}>{t("nav.products")}</Txt>
        {can("manage_products") && <IconButton label={t("product.add")} onPress={() => go.navigate("ProductForm")} style={{ width: 50, height: 50, borderRadius: radius.md, backgroundColor: c.brand }}><Plus size={26} color={c.onBrand} /></IconButton>}
      </View>
      <View style={{ flexDirection: "row", gap: 8, paddingHorizontal: 12, paddingVertical: 12 }}>
        <SearchBox value={search} onChange={setSearch} placeholder={t("product.search")} style={{ flex: 1 }} />
        <ScanButton onCode={setSearch} />
      </View>
      <View style={{ paddingBottom: 12 }}>
        <Choice<Filter> slide value={filter} onChange={(next) => { setStopped(next === "inactive"); navigation.setParams({ filter: next === "low" ? "low" : undefined }); }}
          options={[{ value: "", label: t("common.all") }, { value: "low", label: t("product.low") }, { value: "inactive", label: t("product.inactive") }]} />
      </View>
      {list.error && !list.data ? <LoadError error={list.error} retry={() => list.refetch()} /> : !list.data ? <Loading /> : (
        <FlatList style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: 12, paddingBottom: bottom }} data={rows} keyExtractor={(product) => product.id} onEndReached={more} onEndReachedThreshold={0.6} keyboardShouldPersistTaps="handled"
          refreshControl={<RefreshControl refreshing={pulled} onRefresh={() => void pull()} colors={[c.brand]} progressBackgroundColor={c.sheet} />}
          ListEmptyComponent={blank ? <Empty title={t("product.empty")} hint={t("product.empty.hint")}>{can("manage_products") && <Button look="primary" label={t("product.add")} onPress={() => go.navigate("ProductForm")} />}</Empty> : <Empty title={t("common.nothing")} hint={t("common.nothing.hint")} />}
          ListFooterComponent={list.isFetchingNextPage ? <ActivityIndicator color={c.brand} style={{ padding: 16 }} /> : undefined}
          renderItem={({ item: product, index }) => {
            const low = !isZero(product.min_stock) && compareQuantity(product.stock, product.min_stock) <= 0;
            return (
              <Row first={index === 0} last={index === rows.length - 1} onPress={() => go.navigate("Product", { product })}>
                <Avatar name={product.name} />
                <View style={{ flex: 1 }}>
                  <Txt size="large" w="medium" numberOfLines={2}>{product.name}</Txt>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}><Txt num size="small" tone="ink3">{quantity(product.stock)} {unit(product.unit)}</Txt>{low && <Tag tone="amber">{t("product.low")}</Tag>}</View>
                </View>
                <Txt num size="large" w="semibold">{money(product.sale_price)}</Txt>
              </Row>
            );
          }} />
      )}
    </View>
  );
}

type Move = { id: string; type: string; quantity: string; balance_after: string; reason: string | null; occurred_at: string; user: string };

export function ProductScreen({ route, navigation }: Props<"Product">) {
  const { t, money, quantity, unit, day } = useI18n();
  const { c } = useTheme();
  const { can } = useSession();
  const toast = useToast();
  const { id } = route.params.product;
  const view = useQuery({ queryKey: ["products", id], placeholderData: { data: route.params.product }, queryFn: () => api<{ data: Product }>("GET", `products/${id}`) });
  const product = view.data?.data ?? route.params.product;
  const history = useQuery({ queryKey: ["products", id, "movements"], enabled: can("view_cost"), queryFn: () => api<Rows<Move>>("GET", `products/${id}/movements`).then((r) => r.data) });
  const toggle = useSave(() => api("PATCH", `products/${id}`, { is_active: !product.is_active }), { onSuccess: () => toast(t("common.saved")) });
  useLayoutEffect(() => {
    navigation.setOptions({ headerRight: can("manage_products") ? () => <Pressable accessibilityRole="button" hitSlop={12} onPress={() => navigation.navigate("ProductForm", { product })}><Txt w="medium" tone="brandInk">{t("common.edit")}</Txt></Pressable> : undefined });
  }, [navigation, product, can, t]);
  const facts = ([
    [t("product.avg_cost"), product.average_cost && money(product.average_cost)],
    [t("product.value"), product.stock_value && money(product.stock_value)],
    [t("product.category"), product.category?.name],
    [t("product.barcode"), product.barcode],
    [t("warranty.label"), product.warranty_months && t("warranty.length", { count: product.warranty_months })],
  ] as const).flatMap(([label, value]) => (value ? [[label, value] as const] : []));
  const panel = [usePanel(), { flex: 1, padding: 16 }];
  return (
    <Page refresh={{ busy: false, run: () => { void view.refetch(); void history.refetch(); } }}>
      <View style={{ paddingHorizontal: 12, paddingTop: 6, paddingBottom: 14, gap: 14 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 14, paddingHorizontal: 4 }}><Avatar name={product.name} size={56} /><Txt accessibilityRole="header" size="title" w="bold" style={{ flex: 1 }}>{product.name}</Txt></View>
        <View style={{ flexDirection: "row", gap: 10 }}>
          <View style={panel}><Txt tone="ink2">{t("product.stock")}</Txt><Txt num size="figure" w="bold" tone={compareQuantity(product.stock, "0") <= 0 ? "khata" : "ink"}>{quantity(product.stock)} {unit(product.unit)}</Txt></View>
          <View style={panel}><Txt tone="ink2">{t("product.sale_price")}</Txt><Txt num size="figure" w="bold">{money(product.sale_price)}</Txt></View>
        </View>
        {can("adjust_stock") && <Button large look="primary" label={t("product.count")} onPress={() => navigation.navigate("Count", { product })} />}
        <ErrorNote error={toggle.error ?? view.error} />
      </View>
      <Group>
        {facts.map(([label, value], i) => <Line key={label} last={i === facts.length - 1} label={label} value={value} />)}
      </Group>
      {!!product.elsewhere?.length && <><Heading>{t("branch.elsewhere")}</Heading><Group>{product.elsewhere.map((place, i) => <Line key={place.id} last={i === product.elsewhere!.length - 1} label={place.name} value={`${quantity(place.quantity)} ${unit(product.unit)}`} />)}</Group></>}
      {!!history.data?.length && (
        <>
          <Heading>{t("product.history")}</Heading>
          <Group>
            {history.data.map((move, i) => (
              <Row key={move.id} last={i === history.data.length - 1}>
                <Txt num size="small" tone="ink2" style={{ width: 58 }}>{day(move.occurred_at)}</Txt>
                <View style={{ flex: 1 }}><Txt>{t(`move.${move.type}` as StringKey)}</Txt><Txt size="small" tone="ink2">{[move.reason, move.user].filter(Boolean).join(", ")}</Txt></View>
                <Txt num w="medium" tone={move.quantity.startsWith("-") ? "ink" : "green"}>{move.quantity.startsWith("-") ? "−" : "+"}{quantity(move.quantity.replace("-", ""))}</Txt>
                <Txt num right w="semibold" style={{ width: 64 }}>{quantity(move.balance_after)}</Txt>
              </Row>
            ))}
          </Group>
        </>
      )}
      {can("manage_products") && <Button look="quiet" label={t(product.is_active ? "product.stop" : "product.resume")} busy={toggle.isPending} onPress={() => toggle.mutate()} style={{ margin: 16, alignSelf: "flex-start" }} />}
    </Page>
  );
}

export function CountScreen({ route, navigation }: Props<"Count">) {
  const { product } = route.params;
  const { t, quantity, unit } = useI18n();
  const toast = useToast();
  const [counted, setCounted] = useState("");
  const [reason, setReason] = useState("");
  const parsed = parseNumber(counted, 3);
  const save = useSave(() => api("POST", `products/${product.id}/count`, { quantity: parsed, reason: reason.trim() }), { onSuccess: () => { toast(t("common.saved")); navigation.goBack(); } });
  return (
    <Page padded footer={<><ErrorNote error={save.error} /><Button large look="primary" label={t("common.save")} busy={save.isPending} disabled={!parsed || !reason.trim()} onPress={() => save.mutate()} /></>}>
      <View><Txt size="large" w="semibold">{product.name}</Txt><Txt tone="ink2">{t("product.count.system", { stock: quantity(product.stock), unit: unit(product.unit) })}</Txt></View>
      <NumberField big autoFocus decimals={3} label={t("product.count.actual")} value={counted} onChange={setCounted} />
      <Field label={t("product.count.reason")} placeholder={t("product.count.placeholder")} value={reason} onChange={setReason} maxLength={255} />
    </Page>
  );
}

const plain = (value?: string | null) => (value ? value.replace(/\.00$/, "") : "");

/** The fields a shop needs every day. Sizes, expiry and serial numbers are set up on the website, and saving here leaves them alone. */
export function ProductFormScreen({ route, navigation }: Props<"ProductForm">) {
  const product = route.params?.product;
  const { t, unit } = useI18n();
  const toast = useToast();
  const [form, setForm] = useState({
    name: product?.base_name ?? "", name_alt: product?.name_alt ?? "", unit: product?.unit ?? "pc", sale_price: plain(product?.sale_price), category: product?.category?.name ?? "",
    barcode: product?.barcode ?? "", min_stock: product && !isZero(product.min_stock) ? trimQuantity(product.min_stock) : "", opening_stock: "", purchase_cost: "",
  });
  const set = (field: keyof typeof form) => (value: string) => setForm((f) => ({ ...f, [field]: value }));
  const categories = useQuery({ queryKey: ["categories"], queryFn: () => api<{ data: { id: string; name: string }[] }>("GET", "categories").then((r) => r.data) });
  const optional = (value: string, decimals = 2) => (value === "" ? null : parseNumber(value, decimals));
  const bad = (value: string, decimals = 2) => value !== "" && parseNumber(value, decimals) === null;
  const opening = optional(form.opening_stock, 3);
  const needsCost = !!opening && !isZero(opening) && !optional(form.purchase_cost);
  const invalid = !form.name.trim() || !parseNumber(form.sale_price) || bad(form.min_stock, 3) || bad(form.opening_stock, 3) || needsCost || bad(form.purchase_cost);
  const save = useSave(() => api(product ? "PATCH" : "POST", product ? `products/${product.id}` : "products", {
    name: form.name.trim(), name_alt: form.name_alt.trim() || null, unit: form.unit, sale_price: parseNumber(form.sale_price), category: form.category.trim() || null, barcode: form.barcode.trim() || null, min_stock: optional(form.min_stock, 3),
    ...(!product && { opening_stock: opening, purchase_cost: optional(form.purchase_cost) }),
  }), { onSuccess: () => { toast(t("common.saved")); navigation.goBack(); } });
  const error = useFieldError(save.error);
  const units = UNITS.includes(form.unit) ? UNITS : [form.unit, ...UNITS];
  const typed = form.category.trim();
  const known = categories.data?.filter((k) => k.name !== typed && (!typed || k.name.includes(typed))).slice(0, 8) ?? [];
  return (
    <Page padded footer={<><ErrorNote error={save.error} /><Button large look="primary" testID="save-product" label={t("common.save")} busy={save.isPending} disabled={invalid} onPress={() => save.mutate()} /></>}>
      <Field autoFocus={!product} testID="product-name" label={t("product.name")} value={form.name} onChange={set("name")} maxLength={160} error={error("name")} hint={product?.label ? t("size.shared") : undefined} />
      <NumberField testID="product-price" label={t("product.sale_price")} value={form.sale_price} onChange={set("sale_price")} error={error("sale_price")} />
      <Choice label={t("product.unit")} value={form.unit} onChange={set("unit")} options={units.map((value) => ({ value, label: unit(value) }))} />
      {!product && (
        <View style={{ flexDirection: "row", gap: 12 }}>
          <View style={{ flex: 1 }}><NumberField decimals={3} label={t("product.opening")} value={form.opening_stock} onChange={set("opening_stock")} error={error("opening_stock")} /></View>
          <View style={{ flex: 1 }}><NumberField label={t("product.cost")} value={form.purchase_cost} onChange={set("purchase_cost")} error={needsCost && form.purchase_cost === "" ? t("error.required") : error("purchase_cost")} /></View>
        </View>
      )}
      <Field optional label={t("product.barcode")} value={form.barcode} onChange={set("barcode")} maxLength={60} autoCapitalize="none" autoCorrect={false} end={<ScanButton onCode={set("barcode")} />} />
      <View style={{ gap: 8 }}>
        <Field optional label={t("product.category")} value={form.category} onChange={set("category")} maxLength={80} />
        {known.length > 0 && <Choice value="" onChange={set("category")} options={known.map((k) => ({ value: k.name, label: k.name }))} />}
      </View>
      <NumberField optional decimals={3} label={t("product.min_stock")} value={form.min_stock} onChange={set("min_stock")} />
      <Field optional label={t("product.name_alt")} hint={t("product.name_alt.hint")} value={form.name_alt} onChange={set("name_alt")} maxLength={160} />
    </Page>
  );
}
