import { CommonActions } from "@react-navigation/native";
import { useQuery } from "@tanstack/react-query";
import Check from "lucide-react-native/icons/check";
import ChevronRight from "lucide-react-native/icons/chevron-right";
import UserRound from "lucide-react-native/icons/user-round";
import { useEffect, useState } from "react";
import { View } from "react-native";
import type { Method, Sale } from "@web/api";
import { fromPaisa, isZero, paisa, parseNumber } from "@web/money";
import { localSale } from "@web/offline/local";
import { api, ApiError, failedJustNow, isUnreachable } from "../api";
import { saleBody, sums } from "../cart";
import { useI18n } from "../i18n";
import type { Props } from "../nav";
import { useSave, useSession } from "../session";
import { useTheme } from "../theme";
import { useTill } from "../till-cart";
import { enqueue, tillCopy, tillCustomers, tillSellers } from "../till";
import { Avatar, Button, Choice, DayChoice, ErrorNote, Field, Footer, Group, IconTile, Line, Loading, NumberField, Note, Page, Row, SearchBox, Txt, useMethodOptions, useSettled } from "../ui";
import { FlatList } from "react-native";

export function PayScreen({ navigation }: Props<"Pay">) {
  const { t, money } = useI18n();
  const { c } = useTheme();
  const { me, shop, place } = useSession();
  const { cart, change, clear } = useTill();
  const { customer } = cart;
  const { total } = sums(cart);
  const exact = fromPaisa(total).replace(/\.00$/, "");
  const methods = useMethodOptions();
  const [method, setMethod] = useState<Method>("cash");
  // Until something else is typed, the customer gives the whole amount, also after a price changed.
  const [typed, setTyped] = useState<string | null>(null);
  const amount = typed ?? exact;
  const [reference, setReference] = useState("");
  const [split, setSplit] = useState(false);
  const [cashPart, setCashPart] = useState("");
  const [dueDate, setDueDate] = useState(customer?.due_date ?? "");
  const sellers = useQuery({ queryKey: ["sellers"], queryFn: () => tillSellers(place) }).data ?? [];
  // Until someone is chosen, a sale belongs to the person at the till, if they earn a commission.
  const [chosenSeller, setSeller] = useState<string | null>(null);
  const seller = chosenSeller ?? sellers.find((s) => s.me)?.id ?? "";

  const first = amount === "" ? "0" : parseNumber(amount);
  const second = !split || cashPart === "" ? "0" : parseNumber(cashPart);
  const difference = paisa(first ?? "0") + paisa(second ?? "0") - total;
  const due = difference < 0n ? -difference : 0n;
  const invalid = first === null || second === null;
  const tooMuchDigital = method !== "cash" && paisa(first ?? "0") > total;

  const save = useSave(async (): Promise<Sale> => {
    const body = saleBody(cart, { method, amount: first!, cash: second!, reference: reference.trim(), dueDate, sellers: sellers.length > 0, seller });
    try {
      // The connection failed moments ago. The customer should not wait for it to fail again.
      if (failedJustNow()) throw new ApiError(0, "offline", "");
      return (await api<{ data: Sale }>("POST", "sales", body, { timeout: 12_000 })).data;
    } catch (error) {
      if (!isUnreachable(error)) throw error;
      // The answer may only be lost, so the same ID goes in the queue. The server records it once.
      const soldAt = new Date().toISOString();
      const copy = await tillCopy(place).catch(() => null);
      const names = new Map(cart.lines.filter((l) => !l.typed).map((l) => [l.product.id, l.product]));
      const view = { ...localSale(body, soldAt, { me, shop, details: copy?.shop, customer, names }), seller: sellers.find((s) => s.id === seller)?.name };
      await enqueue({ id: cart.clientId, ...place, soldAt, body: { ...body, offline: true, sold_at: soldAt }, view, state: "pending" });
      return view;
    }
  }, {
    onSuccess: (sale) => {
      // Back from the result leads to the till, never to a bill that is already paid.
      navigation.dispatch(CommonActions.reset({ index: 1, routes: [{ name: "Main", state: { routes: [{ name: "Sell" }] } }, { name: "Done", params: { sale } }] }));
      clear();
    },
    onError: (error) => {
      if (!(error instanceof ApiError) || error.code !== "price_changed") return;
      const { variant_id, price } = error.details;
      change((now) => ({ lines: now.lines.map((l) => (l.product.id === variant_id ? { ...l, product: { ...l.product, sale_price: price } } : l)) }));
    },
  });
  useEffect(() => navigation.addListener("beforeRemove", (event) => { if (save.isPending && event.data.action.type !== "RESET") event.preventDefault(); }), [navigation, save.isPending]);
  const edit = (set: (value: string) => void) => (value: string) => { set(value); save.reset(); };
  const notes = [100, 200, 500, 1000].filter((note) => BigInt(note) * 100n > total).slice(0, 3);
  const needsCustomer = due > 0n && !customer;

  return (
    <Page padded footer={
      <>
        {!invalid && difference !== 0n && (
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
            <Txt size="large" w="semibold" tone={due > 0n ? "khata" : "green"}>{t(due > 0n ? "pos.due" : "pos.change")}</Txt>
            <Txt num size="figure" w="bold" tone={due > 0n ? "khata" : "green"}>{money(fromPaisa(due > 0n ? due : difference))}</Txt>
          </View>
        )}
        <ErrorNote error={save.error} />
        <Button large look="primary" testID="finish-sale" busy={save.isPending} disabled={invalid || tooMuchDigital}
          label={t(due === 0n ? "pos.finish" : customer ? "pos.finish.due" : "pos.customer.pick")} onPress={() => (needsCustomer ? navigation.navigate("PickCustomer") : save.mutate())} />
      </>
    }>
      <View style={{ alignItems: "center", borderRadius: 26, backgroundColor: c.hero, paddingVertical: 16 }}>
        <Txt w="medium" style={{ color: c.onHero2 }}>{t("pos.payable")}</Txt><Txt num size="hero" w="bold" style={{ color: c.onHero }}>{money(fromPaisa(total))}</Txt>
      </View>
      <Choice label={t("method.label")} value={method} options={methods} onChange={(next) => { setMethod(next); if (next === "cash") setSplit(false); save.reset(); }} />
      <View style={{ gap: 10 }}>
        <NumberField big testID="received" label={t("pos.received")} value={amount} onChange={edit(setTyped)} error={tooMuchDigital ? t("error.payment_too_large") : undefined} />
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          <Button label={t("pos.full")} onPress={() => { setTyped(null); save.reset(); }} />
          {method === "cash" && notes.map((note) => <Button key={note} label={money(String(note))} onPress={() => edit(setTyped)(String(note))} />)}
          <Button testID="all-due" label={t("pos.all_due")} onPress={() => { edit(setTyped)("0"); setSplit(false); }} />
        </View>
      </View>
      {method !== "cash" && (
        <>
          {split ? <NumberField label={t("method.cash")} value={cashPart} onChange={edit(setCashPart)} /> : <Button label={t("pos.split")} onPress={() => setSplit(true)} style={{ alignSelf: "flex-start" }} />}
          <Field optional label={t("common.reference")} value={reference} onChange={setReference} maxLength={60} autoCapitalize="characters" autoCorrect={false} hint={method === "bank" ? undefined : t("pos.unverified")} />
        </>
      )}
      <Row first last onPress={() => navigation.navigate("PickCustomer")} style={{ borderWidth: 2, borderRadius: 20, borderColor: needsCustomer ? c.khata : "transparent" }}>
        {customer ? <Avatar name={customer.name} /> : <IconTile tone={needsCustomer ? "khata" : "neutral"}><UserRound size={21} color={needsCustomer ? c.khata : c.ink2} /></IconTile>}
        <View style={{ flex: 1 }}>
          <Txt w="medium" numberOfLines={1}>{customer?.name ?? t(needsCustomer ? "pos.customer.need" : "common.walkin")}</Txt>
          {customer && !isZero(customer.balance) && <Txt num size="small" tone="ink2">{t("pos.prev_due")} {money(customer.balance)}</Txt>}
        </View>
        <ChevronRight size={20} color={c.ink3} />
      </Row>
      {due > 0n && customer && <DayChoice key={customer.id} label={t("pos.due_date")} value={dueDate} onChange={setDueDate} />}
      {sellers.length > 0 && <Choice label={t("pos.seller")} value={seller} onChange={setSeller} options={[{ value: "", label: t("pos.seller.none") }, ...sellers.map((s) => ({ value: s.id, label: s.name }))]} />}
    </Page>
  );
}

/** The change to give back stands largest, because the customer is waiting for it. */
export function DoneScreen({ navigation, route }: Props<"Done">) {
  const { t, money } = useI18n();
  const { sale } = route.params;
  const { c } = useTheme();
  const change = !isZero(sale.change);
  return (
    <Page padded footer={
      <>
        <Button large look="primary" testID="new-sale" label={t("pos.new")} onPress={() => navigation.popToTop()} />
        <Button large label={t("pos.receipt")} onPress={() => navigation.navigate("Sale", { id: sale.id })} />
      </>
    }>
      <View style={{ alignItems: "center", gap: 14, paddingTop: 12 }}>
        <View style={{ width: 84, height: 84, borderRadius: 42, alignItems: "center", justifyContent: "center", backgroundColor: c.greenSoft }}><Check size={42} strokeWidth={2.6} color={c.green} /></View>
        <Txt accessibilityRole="header" size="figure" w="bold">{t("pos.done")}</Txt>
      </View>
      {change && <View style={{ alignItems: "center", borderRadius: 26, backgroundColor: c.hero, paddingVertical: 18 }}><Txt size="large" w="medium" style={{ color: c.onHero2 }}>{t("pos.change")}</Txt><Txt num w="bold" style={{ fontSize: 60, lineHeight: 78, color: c.heroGreen }}>{money(sale.change)}</Txt></View>}
      {sale.id.startsWith("local:") && <Note>{t("offline.done")}</Note>}
      <Group style={{ marginHorizontal: 0 }}>
        <Line last={isZero(sale.due)} label={`${t("common.total")} (${sale.number})`} value={money(sale.total)} />
        {!isZero(sale.due) && <Line last label={[t("receipt.due"), sale.customer?.name].filter(Boolean).join(", ")} value={money(sale.due)} tone="khata" />}
      </Group>
    </Page>
  );
}

export function PickCustomerScreen({ navigation }: Props<"PickCustomer">) {
  const { t, money } = useI18n();
  const { c } = useTheme();
  const { place, can } = useSession();
  const { change } = useTill();
  const [search, setSearch] = useState("");
  const query = useSettled(search);
  const list = useQuery({ queryKey: ["customer", "pick", query], queryFn: () => tillCustomers(place, query), placeholderData: (previous) => previous });
  const name = search.trim() && !/[\d০-৯]/.test(search) ? search.trim() : "";
  return (
    <View style={{ flex: 1, backgroundColor: c.page }}>
      <SearchBox value={search} onChange={setSearch} placeholder={t("pos.customer.find")} style={{ marginHorizontal: 16, marginVertical: 12 }} />
      <View style={{ paddingHorizontal: 16 }}><ErrorNote error={list.error} /></View>
      <FlatList style={{ flex: 1 }} data={list.data?.data ?? []} keyExtractor={(party) => party.id} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 24 }}
        ListHeaderComponent={<Row first last={!list.data?.data.length} onPress={() => { change({ customer: null }); navigation.goBack(); }}><IconTile><UserRound size={21} color={c.ink2} /></IconTile><Txt size="large" w="medium">{t("common.walkin")}</Txt></Row>}
        ListEmptyComponent={list.isPending ? <Loading /> : undefined}
        renderItem={({ item, index }) => (
          <Row last={index === list.data!.data.length - 1} onPress={() => { change({ customer: item }); navigation.goBack(); }}>
            <Avatar name={item.name} />
            <View style={{ flex: 1 }}><Txt size="large" w="medium" numberOfLines={1}>{item.name}</Txt>{item.phone && <Txt num size="small" tone="ink2">{item.phone}</Txt>}</View>
            {!isZero(item.balance) && <Txt num size="large" w="semibold" tone={item.balance.startsWith("-") ? "green" : "khata"}>{money(item.balance.replace("-", ""))}</Txt>}
          </Row>
        )} />
      {can("manage_customers") && <Footer><Button label={name ? t("pos.customer.new", { name }) : t("customer.add")} onPress={() => navigation.navigate("CustomerForm", { forBill: true, name })} /></Footer>}
    </View>
  );
}
