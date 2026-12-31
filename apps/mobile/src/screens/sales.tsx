import { useQuery } from "@tanstack/react-query";
import ShoppingBasket from "lucide-react-native/icons/shopping-basket";
import { Fragment, useEffect, useState } from "react";
import { ActivityIndicator, FlatList, Image, Linking, RefreshControl, Share, View } from "react-native";
import type { Method, Sale, SaleRow } from "@web/api";
import { dhakaDate } from "@web/date";
import { compareQuantity, fromPaisa, isZero, paisa, parseNumber, sumQuantity } from "@web/money";
import type { StringKey } from "@web/strings";
import { api, ApiError } from "../api";
import { BelowBar } from "../glass";
import { useI18n } from "../i18n";
import { useList } from "../list";
import type { Props } from "../nav";
import { printReceipt } from "../print";
import { newClientId, useOnline, useQueue, useSave, useSession } from "../session";
import { Sheet } from "../sheet";
import { useShopLogo } from "../shop-logo";
import { putQueued, queuedSale, removeQueued, type QueuedSale } from "../store";
import { radius, useTheme } from "../theme";
import { announceQueue, syncQueue } from "../till";
import { Avatar, Button, Choice, Empty, ErrorNote, Field, Group, IconTile, LoadError, Loading, NumberField, Note, Page, Row, SearchBox, Tag, Txt, useMethodOptions, useSettled, useToast } from "../ui";

type Status = "" | "due" | "returned" | "reversed" | "review";

export function SalesScreen({ route, navigation }: Props<"Sales">) {
  const { t, money, longDay, time, products } = useI18n();
  const { c } = useTheme();
  const { can } = useSession();
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<Status>(route.params?.status ?? "");
  const query = useSettled(search);
  const { query: list, rows, meta, more, pulled, pull } = useList<SaleRow>(["sales"], "sales", { search: query, status });
  return (
    <BelowBar>
      <SearchBox value={search} onChange={setSearch} placeholder={t("sales.search")} style={{ marginHorizontal: 12, marginBottom: 12 }} />
      <View style={{ paddingBottom: 8 }}>
        <Choice<Status> slide value={status} onChange={setStatus} options={[{ value: "", label: t("common.all") }, { value: "due", label: t("sales.due") }, { value: "returned", label: t("sales.returned") }, { value: "reversed", label: t("sales.reversed") }, ...(can("reverse_sale") ? [{ value: "review" as const, label: t("sales.review") }] : [])]} />
      </View>
      {list.error && !list.data ? <LoadError error={list.error} retry={() => list.refetch()} /> : !list.data ? <Loading /> : (
        <FlatList contentContainerStyle={{ paddingHorizontal: 12 }} data={rows} keyExtractor={(sale) => sale.id} onEndReached={more} onEndReachedThreshold={0.6} keyboardShouldPersistTaps="handled"
          refreshControl={<RefreshControl refreshing={pulled} onRefresh={() => void pull()} colors={[c.brand]} progressBackgroundColor={c.sheet} />}
          ListEmptyComponent={meta?.total === 0 && !query && !status ? <Empty title={t("sales.empty")} hint={t("sales.empty.hint")} /> : <Empty title={t("common.nothing")} hint={t("common.nothing.hint")} />}
          ListFooterComponent={<View style={{ height: 48 }}>{list.isFetchingNextPage && <ActivityIndicator color={c.brand} />}</View>}
          renderItem={({ item: sale, index }) => {
            const date = dhakaDate(0, sale.occurred_at);
            const first = index === 0 || dhakaDate(0, rows[index - 1].occurred_at) !== date;
            const last = index === rows.length - 1 || dhakaDate(0, rows[index + 1].occurred_at) !== date;
            return (
              <Fragment>
                {first && <Txt w="medium" tone="ink2" style={{ paddingHorizontal: 4, paddingTop: 18, paddingBottom: 8 }}>{longDay(date)}</Txt>}
                <Row first={first} last={last} onPress={() => navigation.navigate("Sale", { id: sale.id })}>
                  {sale.customer ? <Avatar name={sale.customer.name} /> : <IconTile><ShoppingBasket size={20} color={c.ink3} /></IconTile>}
                  <View style={{ flex: 1 }}>
                    <Txt size="large" w="medium" numberOfLines={1}>{sale.customer?.name ?? products(sale.products)}</Txt>
                    <Txt num size="small" tone="ink2" numberOfLines={1}>{sale.number}, {time(sale.occurred_at)}{sale.customer && `, ${products(sale.products)}`}</Txt>
                  </View>
                  <View style={{ alignItems: "flex-end" }}>
                    <Txt num size="large" w="semibold" tone={sale.status === "reversed" ? "ink3" : "ink"} style={sale.status === "reversed" && { textDecorationLine: "line-through" }}>{money(sale.total)}</Txt>
                    {sale.status === "reversed" ? <Tag>{t("receipt.cancelled")}</Tag> : !isZero(sale.due) && <Tag tone="khata">{`${t("receipt.due")} ${money(sale.due)}`}</Tag>}
                  </View>
                </Row>
              </Fragment>
            );
          }} />
      )}
    </BelowBar>
  );
}

/** A sale still on this phone is read from its queue. Once sent, the server's record is shown. */
async function loadSale(id: string): Promise<Sale> {
  if (id.startsWith("local:")) {
    const queued = await queuedSale(id.slice(6));
    if (!queued) throw new ApiError(404, "not_found", "");
    return queued.serverId ? loadSale(queued.serverId).catch(() => queued.view) : queued.view;
  }
  return (await api<{ data: Sale }>("GET", `sales/${id}`)).data;
}

export function SaleScreen({ route, navigation }: Props<"Sale">) {
  const { id } = route.params;
  const i18n = useI18n();
  const { t, o, money, quantity, unit, day, fullDay, time, flagText } = i18n;
  const { c } = useTheme();
  const { can } = useSession();
  const toast = useToast();
  const queue = useQueue();
  const logo = useShopLogo();
  const view = useQuery({ queryKey: ["sale", id, queue.length, queue.filter((sale) => sale.state === "synced").length], placeholderData: (previous) => previous, queryFn: () => loadSale(id) });
  const sale = view.data;
  const review = useSave(() => api("POST", `sales/${sale!.id}/review`));
  if (view.error && !sale) return <LoadError error={view.error} retry={() => view.refetch()} />;
  if (!sale) return <Loading />;
  const local = sale.id.startsWith("local:");
  const discount = fromPaisa(paisa(sale.item_discount) + paisa(sale.invoice_discount));
  const message = t("receipt.message", {
    shop: sale.shop.name, number: local ? "" : sale.number, total: money(sale.total), paid: money(sale.paid), due: money(sale.due),
    items: sale.items.map((item) => `${item.name} ${quantity(item.quantity)} ${unit(item.unit)}: ${money(item.line_total)}`).join("\n"),
  });
  const send = async () => {
    try {
      if (sale.customer_phone) await Linking.openURL(`https://wa.me/88${sale.customer_phone}?text=${encodeURIComponent(message)}`);
      else await Share.share({ message });
    } catch { toast(o("open.failed")); }
  };
  const print = () => void printReceipt(sale, i18n, logo).catch(() => toast(o("print.failed")));
  const changeable = !local && sale.status === "posted" && can("reverse_sale");
  const ink = { color: "#17191c" };
  const pair = (left: string, right: string, look: { w?: "bold" | "semibold"; size?: "small" | "large" | "title" } = {}, key?: string) => (
    <View key={key} style={{ flexDirection: "row", justifyContent: "space-between", gap: 12 }}><Txt {...look} style={[ink, { flexShrink: 1 }]}>{left}</Txt><Txt num right {...look} style={ink}>{right}</Txt></View>
  );
  const box = { borderTopWidth: 1, borderStyle: "dashed", borderColor: "#17191c66", paddingVertical: 8 } as const;

  return (
    <Page footer={<View style={{ flexDirection: "row", gap: 10 }}><Button large label={sale.customer_phone ? "WhatsApp" : o("receipt.share")} onPress={() => void send()} style={{ flex: 1 }} /><Button large look="primary" label={t("receipt.print")} onPress={print} style={{ flex: 1 }} /></View>}>
      <View style={{ padding: 16, gap: 14 }}>
        {local && <Note>{`${t("offline.pending")}: ${t("offline.number.hint")}`}</Note>}
        {sale.synced_at && sale.flags.length === 0 && <Tag>{t("offline.tag")}</Tag>}
        {sale.flags.length > 0 && (
          <View style={{ backgroundColor: c.amberSoft, borderRadius: radius.lg, padding: 16, gap: 8 }}>
            <Txt w="semibold">{t("flag.title")}</Txt>
            {sale.flags.map((flag, i) => <Txt key={i}>{flagText(flag)}</Txt>)}
            {sale.reviewed_at ? <Txt tone="ink2">{t("flag.reviewed")}, {day(sale.reviewed_at)}</Txt> : can("reverse_sale") && <Button label={t("flag.review")} busy={review.isPending} onPress={() => review.mutate()} style={{ alignSelf: "flex-start" }} />}
            <ErrorNote error={review.error} />
          </View>
        )}
        {/* Paper stays white in the dark theme too. */}
        <View style={{ backgroundColor: "#fff", borderRadius: radius.md, boxShadow: c.panelShadow, paddingHorizontal: 20, paddingVertical: 24 }}>
          <View style={{ alignItems: "center", paddingBottom: 12 }}>
            {logo && <Image source={{ uri: logo }} resizeMode="contain" fadeDuration={0} style={{ width: 176, height: 64, marginBottom: 8 }} />}
            <Txt size="title" w="bold" style={[ink, { textAlign: "center" }]}>{sale.shop.name}</Txt>
            {[sale.shop.branch, sale.shop.address, sale.shop.phone, sale.shop.vat_number && `BIN: ${sale.shop.vat_number}`].filter(Boolean).map((line) => <Txt key={line} style={[ink, { textAlign: "center" }]}>{line}</Txt>)}
            {sale.status === "reversed" && <Txt size="large" w="bold" tone="khata">{t("receipt.cancelled")}</Txt>}
          </View>
          <View style={box}>
            {pair(sale.number, `${day(sale.occurred_at)}, ${time(sale.occurred_at)}`, { size: "small" })}
            {pair(t("pos.customer"), sale.customer?.name ?? t("common.walkin"), { size: "small" })}
            {pair(t("receipt.served"), sale.seller ?? sale.cashier, { size: "small" })}
          </View>
          <View style={[box, { gap: 6 }]}>
            {sale.items.map((item) => (
              <View key={item.id}>
                <Txt w="medium" style={ink}>{item.name}</Txt>
                {pair(`${quantity(item.quantity)} ${unit(item.unit)} × ${money(item.unit_price)}`, money(item.line_total))}
                {item.serials.length > 0 && <Txt size="small" style={ink}>{t("serial.numbers")}: {item.serials.join(", ")}</Txt>}
                {item.warranty_until && <Txt size="small" style={ink}>{t("warranty.until", { date: fullDay(item.warranty_until) })}</Txt>}
              </View>
            ))}
          </View>
          <View style={box}>
            {!isZero(discount) && <>{pair(t("receipt.subtotal"), money(sale.subtotal))}{pair(t("pos.discount"), `−${money(discount)}`)}</>}
            {pair(t("common.total"), money(sale.total), { size: "title", w: "bold" })}
            {!!sale.vat && !isZero(sale.vat) && pair(t("vat.included"), money(sale.vat))}
            {sale.payments.map((p, i) => pair(`${t(`method.${p.method}` as StringKey)}${p.reference ? ` (${p.reference})` : ""}`, money(p.amount), {}, String(i)))}
            {!isZero(sale.due) && pair(t("receipt.due"), money(sale.due), { w: "bold" })}
            {!isZero(sale.change) && pair(t("pos.change"), money(sale.change))}
            {sale.returns.map((back) => pair(`${t("return.on_receipt")} ${back.number}, ${day(back.occurred_at)}`, `−${money(back.total)}`, {}, back.id))}
          </View>
          {sale.instalments.length > 0 && <View style={box}><Txt w="semibold" style={ink}>{t("plan.on_receipt")}</Txt>{sale.instalments.map((part) => pair(fullDay(part.due_on), money(part.amount), { size: "small" }, String(part.position)))}</View>}
          <Txt style={[ink, { textAlign: "center", paddingTop: 8 }]}>{t("receipt.thanks")}</Txt>
        </View>
        {changeable && (
          <View style={{ flexDirection: "row", gap: 10 }}>
            {sale.items.some((item) => !isZero(sumQuantity(item.quantity, `-${item.returned}`))) && <Button label={t("return.start")} onPress={() => navigation.navigate("Return", { sale })} style={{ flex: 1 }} />}
            {sale.returns.length === 0 && <Button label={t("sales.reverse")} onPress={() => navigation.navigate("CancelSale", { id: sale.id })} style={{ flex: 1 }} />}
          </View>
        )}
      </View>
    </Page>
  );
}

export function CancelSaleScreen({ route, navigation }: Props<"CancelSale">) {
  const { t } = useI18n();
  const toast = useToast();
  const [reason, setReason] = useState("");
  const save = useSave(() => api("POST", `sales/${route.params.id}/reverse`, { reason: reason.trim() }), { onSuccess: () => { toast(t("sales.reversed.done")); navigation.goBack(); } });
  return (
    <Page padded footer={<><ErrorNote error={save.error} /><Button large look="danger" label={t("sales.reverse")} busy={save.isPending} disabled={!reason.trim()} onPress={() => save.mutate()} /></>}>
      <Txt size="large">{t("sales.reverse.body")}</Txt>
      <Field autoFocus label={t("sales.reverse.reason")} value={reason} onChange={setReason} maxLength={255} />
    </Page>
  );
}

/** Some or all goods of a sale come back. The server works out the amount, so the discount is shared fairly. */
export function ReturnScreen({ route, navigation }: Props<"Return">) {
  const { sale } = route.params;
  const { t, money, quantity, unit } = useI18n();
  const { c } = useTheme();
  const toast = useToast();
  const methods = useMethodOptions();
  const [clientId] = useState(newClientId);
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [serials, setSerials] = useState<Record<string, string[]>>({});
  const [restock, setRestock] = useState<"good" | "damaged">("good");
  const [settle, setSettle] = useState<"due_first" | "refund">("due_first");
  const [method, setMethod] = useState<Method>("cash");
  const [reason, setReason] = useState("");

  const back = new Set(sale.returns.flatMap((r) => r.serials));
  const rows = sale.items.map((item) => ({ ...item, left: sumQuantity(item.quantity, `-${item.returned}`), numbered: item.serials.length > 0 && compareQuantity(item.quantity, String(item.serials.length)) === 0 })).filter((item) => !isZero(item.left));
  const typed = rows.map((item) => ({ item, value: amounts[item.id] ?? "" })).filter(({ value }) => value !== "" && !isZero(parseNumber(value, 3) ?? "1"));
  const valid = typed.length > 0 && typed.every(({ item, value }) => { const q = parseNumber(value, 3); return q !== null && compareQuantity(q, item.left) <= 0; });
  const items = typed.map(({ item, value }) => ({ sale_item_id: item.id, quantity: parseNumber(value, 3), ...(!!serials[item.id]?.length && { serials: serials[item.id] }) }));
  const now = JSON.stringify({ items, settle });
  const wanted = useSettled(now);
  const quote = useQuery({
    queryKey: ["sale", sale.id, "return", wanted], enabled: valid,
    queryFn: () => api<{ data: { total: string; credited: string; refunded: string } }>("POST", `sales/${sale.id}/returns/quote`, JSON.parse(wanted)).then((r) => r.data),
  });
  const save = useSave(() => api("POST", `sales/${sale.id}/returns`, { client_id: clientId, items, settle, method, restock: restock === "good", reason: reason.trim() }), {
    onSuccess: () => { toast(t("return.done")); navigation.goBack(); },
  });
  const set = (id: string, value: string) => { setAmounts((a) => ({ ...a, [id]: value })); save.reset(); };
  const answer = valid && wanted === now ? quote.data : undefined;

  return (
    <Page padded footer={
      <>
        {answer && !isZero(answer.credited) && <View style={{ flexDirection: "row", justifyContent: "space-between" }}><Txt>{t("return.credited")}</Txt><Txt num w="semibold">{money(answer.credited)}</Txt></View>}
        {answer && <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}><Txt size="large" w="semibold">{t("return.refunded")}</Txt><Txt num size="figure" w="bold">{money(answer.refunded)}</Txt></View>}
        <ErrorNote error={save.error ?? (valid ? quote.error : null)} />
        <Button large look="primary" label={t("return.save")} busy={save.isPending} disabled={!answer || !reason.trim()} onPress={() => save.mutate()} />
      </>
    }>
      <Txt tone="ink2">{t("return.lead")}</Txt>
      <Group style={{ marginHorizontal: 0 }}>
        {rows.map((item) => {
          const value = amounts[item.id] ?? "";
          const over = compareQuantity(parseNumber(value, 3) ?? "0", item.left) > 0;
          const picked = serials[item.id] ?? [];
          return (
            <View key={item.id} style={{ padding: 16, gap: 8, borderBottomWidth: 1, borderColor: c.line }}>
              <View><Txt w="medium">{item.name}</Txt><Txt size="small" tone="ink2">{t("return.sold", { sold: quantity(item.quantity), unit: unit(item.unit) })}{!isZero(item.returned) && `, ${t("return.left", { left: quantity(item.left) })}`}</Txt></View>
              {item.numbered ? item.serials.filter((serial) => !back.has(serial)).map((serial) => {
                const chosen = picked.includes(serial);
                return <Button key={serial} look={chosen ? "primary" : "plain"} label={serial} accessibilityState={{ checked: chosen }} onPress={() => { const next = chosen ? picked.filter((s) => s !== serial) : [...picked, serial]; setSerials((s) => ({ ...s, [item.id]: next })); set(item.id, String(next.length)); }} />;
              }) : <NumberField decimals={3} label={t("pos.quantity")} placeholder="0" value={value} onChange={(v) => set(item.id, v)} error={over ? t("return.left", { left: quantity(item.left) }) : undefined} end={<Button label={t("common.all")} onPress={() => set(item.id, item.left.replace(/\.?0+$/, ""))} />} />}
            </View>
          );
        })}
      </Group>
      <Choice label={t("return.condition")} value={restock} onChange={setRestock} options={[{ value: "good", label: t("return.good") }, { value: "damaged", label: t("return.damaged") }]} />
      {sale.customer && <Choice label={t("return.settle")} value={settle} onChange={(next) => { setSettle(next); save.reset(); }} options={[{ value: "due_first", label: t("return.due_first") }, { value: "refund", label: t("return.refund") }]} />}
      {answer && !isZero(answer.refunded) && <Choice label={t("return.method")} value={method} onChange={setMethod} options={methods} />}
      <Field label={t("return.reason")} value={reason} onChange={setReason} maxLength={255} />
    </Page>
  );
}

/** Sales that this phone made without internet, and what became of each. */
export function WaitingScreen({ navigation }: Props<"Waiting">) {
  const { t, money, day, time, errorText } = useI18n();
  const { c } = useTheme();
  const { me } = useSession();
  const online = useOnline();
  const toast = useToast();
  const queue = useQueue();
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState<QueuedSale | null>(null);
  const mine = queue.filter((sale) => sale.userId === me.id).reverse();
  const others = queue.filter((sale) => sale.userId !== me.id && sale.state !== "synced").length;
  const waiting = mine.some((sale) => sale.state === "pending");
  const send = async () => {
    setBusy(true);
    const count = await syncQueue(me.id).catch(() => 0);
    setBusy(false);
    if (count) toast(t("offline.synced", { count }));
  };
  const retry = async (sale: QueuedSale) => { await putQueued({ ...sale, state: "pending", error: undefined }); announceQueue(); await send(); };
  useEffect(() => { announceQueue(); }, []);
  return (
    <Page footer={waiting && <Button large look="primary" label={t(busy ? "offline.sending" : "offline.send")} disabled={busy} onPress={() => void send()} />}>
      <View style={{ padding: 16, gap: 10 }}>
        <Txt tone="ink2">{t("offline.lead")}</Txt>
        {!online && waiting && <Note>{t("offline.banner.plain")}</Note>}
        {others > 0 && <Note>{t("offline.others", { count: others })}</Note>}
      </View>
      {mine.length === 0 ? <Empty title={t("offline.empty")} hint={t("offline.empty.hint")} /> : (
        <Group>
          {mine.map((sale, i) => (
            <View key={sale.id}>
              <Row last={sale.state === "failed" || i === mine.length - 1} onPress={() => navigation.navigate("Sale", { id: `local:${sale.id}` })}>
                <View style={{ flex: 1 }}><Txt size="large" w="medium" numberOfLines={1}>{sale.view.customer?.name ?? sale.view.products.join(", ")}</Txt><Txt num size="small" tone="ink2">{sale.view.number}, {day(sale.soldAt)}, {time(sale.soldAt)}</Txt></View>
                <View style={{ alignItems: "flex-end" }}><Txt num size="large" w="semibold">{money(sale.view.total)}</Txt><Tag tone={sale.state === "failed" ? "khata" : sale.state === "synced" ? "green" : "amber"}>{t(sale.state === "failed" ? "offline.state.failed" : sale.state === "synced" ? "offline.state.synced" : "offline.pending")}</Tag></View>
              </Row>
              {sale.state === "failed" && sale.error && (
                <View style={{ paddingHorizontal: 16, paddingBottom: 14, gap: 10, borderBottomWidth: 1, borderColor: c.line }}>
                  <Txt w="medium" tone="khata">{errorText(new ApiError(400, sale.error.code, sale.error.message, {}, sale.error.details))}</Txt>
                  <View style={{ flexDirection: "row", gap: 10 }}><Button label={t("offline.retry")} disabled={busy} onPress={() => void retry(sale)} /><Button look="quiet" label={t("offline.remove")} onPress={() => setRemoving(sale)} /></View>
                </View>
              )}
            </View>
          ))}
        </Group>
      )}
      {removing && (
        <Sheet title={t("offline.remove")} onClose={() => setRemoving(null)}>
          <Txt size="large">{t("offline.remove.body")}</Txt>
          <Button large look="danger" label={t("offline.remove")} onPress={() => { void removeQueued(removing.id).then(announceQueue); setRemoving(null); }} />
        </Sheet>
      )}
    </Page>
  );
}
