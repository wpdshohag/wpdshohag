import type { BottomTabScreenProps } from "@react-navigation/bottom-tabs";
import { useQuery } from "@tanstack/react-query";
import Plus from "lucide-react-native/icons/plus";
import { useLayoutEffect, useState } from "react";
import { ActivityIndicator, FlatList, Linking, Pressable, RefreshControl, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { Method, Page as Rows, Party, Plan } from "@web/api";
import { dhakaDate } from "@web/date";
import { fromPaisa, isZero, paisa, parseNumber } from "@web/money";
import { draftCustomer } from "@web/offline/local";
import { normalizePhone } from "@web/phone";
import type { StringKey } from "@web/strings";
import { api, ApiError, isUnreachable } from "../api";
import { useI18n } from "../i18n";
import { useList } from "../list";
import { useGo, type Props, type Tabs } from "../nav";
import { newClientId, useSave, useSession, useShopDetails } from "../session";
import { useTheme } from "../theme";
import { useTill } from "../till-cart";
import { Button, Choice, DayChoice, Empty, ErrorNote, Field, IconButton, LoadError, Loading, Note, NumberField, Page, Row, SearchBox, Txt, useFieldError, useMethodOptions, useSettled, useToast } from "../ui";

const isPast = (date: string) => date <= dhakaDate();
const owes = (party: Party) => !isZero(party.balance) && !party.balance.startsWith("-");

export function BakiScreen({ route, navigation }: BottomTabScreenProps<Tabs, "Baki">) {
  const { t, money, day } = useI18n();
  const { c } = useTheme();
  const { can } = useSession();
  const go = useGo();
  const insets = useSafeAreaInsets();
  const [search, setSearch] = useState("");
  const query = useSettled(search);
  const show = route.params?.filter ?? "all";
  const [due, setDue] = useState(false);
  const filter = show === "promised" ? "promised" : due ? "due" : "";
  const { query: list, rows, meta, more, pulled, pull } = useList<Party, { total_due: string; due_count: number }>(["customer", "list"], "customers", { search: query, filter });
  const blank = meta?.total === 0 && !query && !filter;
  return (
    <View style={{ flex: 1, backgroundColor: c.page, paddingTop: insets.top }}>
      <View style={{ flexDirection: "row", alignItems: "center", paddingLeft: 16, paddingRight: 8, paddingTop: 12 }}>
        <View style={{ flex: 1 }}>
          <Txt tone="ink2">{t("customer.total_due")}{meta && `, ${t("customer.due_count", { count: meta.due_count })}`}</Txt>
          <Txt num size="total" w="bold" tone="khata">{meta ? money(meta.total_due) : " "}</Txt>
        </View>
        {can("manage_customers") && <IconButton label={t("customer.add")} onPress={() => go.navigate("CustomerForm")} style={{ width: 50, height: 50, borderRadius: 25, backgroundColor: c.brand, marginRight: 8 }}><Plus size={26} color={c.onBrand} /></IconButton>}
      </View>
      <SearchBox value={search} onChange={setSearch} placeholder={t("pos.customer.find")} style={{ marginHorizontal: 16, marginTop: 6, marginBottom: 10 }} />
      <View style={{ paddingBottom: 10, borderBottomWidth: 1, borderColor: c.line }}>
        <Choice slide value={filter} onChange={(next) => { setDue(next === "due"); navigation.setParams({ filter: next === "promised" ? "promised" : undefined }); }}
          options={[{ value: "", label: t("common.all") }, { value: "due", label: t("customer.only_due") }, { value: "promised", label: t("customer.filter.promised") }]} />
      </View>
      {list.error && !list.data ? <LoadError error={list.error} retry={() => list.refetch()} /> : !list.data ? <Loading /> : (
        <FlatList style={{ flex: 1 }} data={rows} keyExtractor={(party) => party.id} onEndReached={more} onEndReachedThreshold={0.6} keyboardShouldPersistTaps="handled"
          refreshControl={<RefreshControl refreshing={pulled} onRefresh={() => void pull()} colors={[c.brand]} progressBackgroundColor={c.sheet} />}
          ListEmptyComponent={blank ? <Empty title={t("customer.empty")} hint={t("customer.empty.hint")}>{can("manage_customers") && <Button look="primary" label={t("customer.add")} onPress={() => go.navigate("CustomerForm")} />}</Empty> : <Empty title={t("common.nothing")} hint={t("common.nothing.hint")} />}
          ListFooterComponent={list.isFetchingNextPage ? <ActivityIndicator color={c.brand} style={{ padding: 16 }} /> : undefined}
          renderItem={({ item: party }) => (
            <Row onPress={() => go.navigate("Customer", { id: party.id, name: party.name })}>
              <View style={{ flex: 1 }}>
                <Txt size="large" w="medium" numberOfLines={1}>{party.name}</Txt>
                {(party.phone || party.address) && <Txt num size="small" tone="ink2" numberOfLines={1}>{party.phone ?? party.address}</Txt>}
                {party.due_date && owes(party) && <Txt size="small" w={isPast(party.due_date) ? "medium" : "regular"} tone={isPast(party.due_date) ? "khata" : "ink2"}>{t("customer.promised", { date: day(party.due_date) })}</Txt>}
              </View>
              <View>
                {party.balance.startsWith("-") && <Txt right size="small" tone="ink2">{t("party.balance.advance")}</Txt>}
                <Txt num right size="large" w="semibold" tone={isZero(party.balance) ? "ink3" : party.balance.startsWith("-") ? "green" : "khata"}>{money(party.balance.replace("-", ""))}</Txt>
              </View>
            </Row>
          )} />
      )}
    </View>
  );
}

type Entry = { id: string; type: string; memo: string | null; occurred_at: string; debit: string; credit: string; balance: string; document: { id: string; number: string } | null };

/** One page of the paper khata: what was taken, what was paid, and the balance after each line. */
export function CustomerScreen({ route, navigation }: Props<"Customer">) {
  const { id } = route.params;
  const { t, money, day } = useI18n();
  const { c } = useTheme();
  const { can } = useSession();
  const { query: view, rows, meta, more, pulled, pull } = useList<Entry, { party: Party }>(["customer", id], `customers/${id}`, {});
  const party = meta?.party;
  useLayoutEffect(() => {
    navigation.setOptions({
      title: party?.name ?? route.params.name,
      headerRight: party && can("manage_customers") ? () => <Pressable accessibilityRole="button" hitSlop={12} onPress={() => navigation.navigate("CustomerForm", { party })}><Txt w="medium" tone="brandInk">{t("common.edit")}</Txt></Pressable> : undefined,
    });
  }, [navigation, party, route.params.name, can, t]);
  if (view.error && !view.data) return <LoadError error={view.error} retry={() => view.refetch()} />;
  if (!party) return <Loading />;
  const advance = party.balance.startsWith("-");
  const open = (phone: string) => void Linking.openURL(`tel:${phone}`).catch(() => {});
  const rule = <View style={{ width: 4, alignSelf: "stretch", borderLeftWidth: 1, borderRightWidth: 1, borderColor: c.khata }} />;

  return (
    <View style={{ flex: 1, backgroundColor: c.page }}>
      <FlatList data={rows} keyExtractor={(entry) => entry.id} onEndReached={more} onEndReachedThreshold={0.6} refreshControl={<RefreshControl refreshing={pulled} onRefresh={() => void pull()} colors={[c.brand]} progressBackgroundColor={c.sheet} />}
        ListHeaderComponent={
          <>
            <View style={{ padding: 16, gap: 2 }}>
              <Txt tone="ink2">{t(isZero(party.balance) ? "party.balance.clear" : advance ? "party.balance.advance" : "party.balance.due")}</Txt>
              <Txt num w="bold" tone={isZero(party.balance) ? "ink2" : advance ? "green" : "khata"} style={{ fontSize: 40, lineHeight: 52 }}>{money(party.balance.replace("-", ""))}</Txt>
              {party.phone && <Pressable accessibilityRole="link" hitSlop={8} onPress={() => open(party.phone!)}><Txt num tone="brandInk" w="medium">{party.phone}</Txt></Pressable>}
              {party.address && <Txt tone="ink2">{party.address}</Txt>}
              {owes(party) && party.due_date && <Txt w={isPast(party.due_date) ? "medium" : "regular"} tone={isPast(party.due_date) ? "khata" : "ink2"}>{t("customer.promised", { date: day(party.due_date) })}</Txt>}
              {party.last_reminded_at && <Txt tone="ink2">{t("customer.remind.last", { date: day(party.last_reminded_at) })}</Txt>}
              {party.credit_limit && <Txt tone="ink2">{t("customer.limit")}: {money(party.credit_limit)}</Txt>}
              {party.note && <Txt tone="ink2">{party.note}</Txt>}
            </View>
            {can("collect_due") && (
              <View style={{ flexDirection: "row", gap: 10, paddingHorizontal: 16, paddingBottom: 18 }}>
                {owes(party) && <Button large label={t("customer.remind")} onPress={() => navigation.navigate("Remind", { party })} style={{ flex: 1 }} />}
                <Button large look="primary" testID="collect" label={t("customer.collect")} onPress={() => navigation.navigate("Collect", { party })} style={{ flex: 1 }} />
              </View>
            )}
            <View style={{ flexDirection: "row", gap: 10, paddingHorizontal: 12, paddingVertical: 6, borderTopWidth: 1, borderBottomWidth: 1, borderColor: c.line, backgroundColor: c.sheet }}>
              <Txt size="small" tone="ink2" style={{ width: 62 }}>{t("common.date")}</Txt>
              <Txt size="small" tone="ink2" style={{ flex: 1, paddingLeft: 14 }}>{t("party.ledger")}</Txt>
              <Txt size="small" tone="ink2" right style={{ width: 78 }}>{t("common.amount")}</Txt>
              <Txt size="small" tone="ink2" right style={{ width: 78 }}>{t("party.balance")}</Txt>
            </View>
          </>
        }
        ListEmptyComponent={<Txt tone="ink2" style={{ padding: 16 }}>{t("party.balance.clear")}</Txt>}
        ListFooterComponent={<View style={{ height: 40 }}>{view.isFetchingNextPage && <ActivityIndicator color={c.brand} />}</View>}
        renderItem={({ item: entry }) => (
          <Pressable android_ripple={{ color: c.ripple }} disabled={!entry.document} onPress={() => entry.document && navigation.navigate("Sale", { id: entry.document.id })}
            style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 12, minHeight: 54, borderBottomWidth: 1, borderColor: c.line, backgroundColor: c.sheet }}>
            <Txt num size="small" tone="ink2" style={{ width: 62 }}>{day(entry.occurred_at)}</Txt>
            {rule}
            <View style={{ flex: 1, paddingVertical: 6 }}>
              <Txt w="medium" tone={entry.document ? "brandInk" : "ink"}>{t(`entry.${entry.type}` as StringKey)}</Txt>
              {(entry.document || entry.memo) && <Txt num size="small" tone="ink2" numberOfLines={2}>{[entry.document?.number, entry.memo].filter(Boolean).join(", ")}</Txt>}
            </View>
            <Txt num right tone={isZero(entry.credit) ? "ink" : "green"} style={{ width: 78 }}>{isZero(entry.credit) ? money(entry.debit) : `−${money(entry.credit)}`}</Txt>
            <Txt num right w="semibold" style={{ width: 78 }}>{money(entry.balance)}</Txt>
          </Pressable>
        )} />
    </View>
  );
}

/** Baki of a customer with instalments goes to the plan first, unless the shopkeeper chooses otherwise. */
export function CollectScreen({ route, navigation }: Props<"Collect">) {
  const { party } = route.params;
  const { t, money } = useI18n();
  const toast = useToast();
  const methods = useMethodOptions();
  const [clientId] = useState(newClientId);
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<Method>("cash");
  const [reference, setReference] = useState("");
  const [dueDate, setDueDate] = useState(party.due_date ?? "");
  const [chosen, setChosen] = useState<string | null>(null);
  const plans = useQuery({ queryKey: ["instalments", party.id], queryFn: () => api<Rows<Plan>>("GET", `instalments?customer_id=${party.id}`).then((r) => r.data) });
  const plan = plans.data?.find((p) => p.sale_id === (chosen ?? plans.data[0]?.sale_id));
  const now = plan?.next ? fromPaisa(paisa(plan.next.amount) - paisa(plan.next.paid)) : null;
  const whole = plan ? plan.remaining : party.balance;
  const parsed = parseNumber(amount);
  const partial = !plan && !!parsed && !isZero(parsed) && paisa(parsed) < paisa(party.balance);
  const save = useSave((allowAdvance: boolean) => api<{ data: { balance: string } }>("POST", plan ? `instalments/${plan.sale_id}/payments` : `customers/${party.id}/payments`, {
    client_id: clientId, amount: parsed, method, reference: reference.trim() || null, ...(!plan && { allow_advance: allowAdvance }), ...(partial && { due_date: dueDate || null }),
  }), { onSuccess: ({ data }) => { toast(t("customer.collected", { balance: money(data.balance) })); navigation.goBack(); } });
  const over = save.error instanceof ApiError && save.error.code === "more_than_due" && !plan;
  const edit = (value: string) => { setAmount(value); save.reset(); };
  const quick = [...new Set([now, whole])].filter((v): v is string => !!v && !isZero(v) && !v.startsWith("-"));

  return (
    <Page padded footer={
      <>
        {over ? <Note>{t("party.advance.confirm")}</Note> : <ErrorNote error={save.error ?? plans.error} />}
        {over ? <Button large look="primary" label={t("party.advance.ok")} busy={save.isPending} onPress={() => save.mutate(true)} />
          : <Button large look="primary" testID="save-payment" label={t("common.save")} busy={save.isPending} disabled={!parsed || isZero(parsed) || !plans.data} onPress={() => save.mutate(false)} />}
      </>
    }>
      <View><Txt size="large" w="semibold">{party.name}</Txt><Txt num tone="ink2">{t(party.balance.startsWith("-") ? "party.balance.advance" : "party.balance.due")} {money(party.balance.replace("-", ""))}</Txt></View>
      {!!plans.data?.length && <Choice label={t("plan.for")} value={plan?.sale_id ?? ""} onChange={(v) => { setChosen(v); save.reset(); }} options={[...plans.data.map((p) => ({ value: p.sale_id, label: t("plan.option", { number: p.number, amount: money(p.remaining) }) })), { value: "", label: t("plan.general") }]} />}
      <View style={{ gap: 10 }}>
        <NumberField big autoFocus testID="amount" label={t("customer.collect.amount")} value={amount} onChange={edit} />
        <View style={{ flexDirection: "row", gap: 8 }}>{quick.map((v) => <Button key={v} label={money(v)} onPress={() => edit(v.replace(/\.00$/, ""))} />)}</View>
      </View>
      <Choice label={t("method.label")} value={method} options={methods} onChange={setMethod} />
      {method !== "cash" && <Field optional label={t("common.reference")} value={reference} onChange={setReference} maxLength={60} autoCapitalize="characters" autoCorrect={false} />}
      {partial && <DayChoice label={t("customer.due_date")} value={dueDate} onChange={setDueDate} />}
    </Page>
  );
}

/** Opens WhatsApp or SMS with the text ready. The shopkeeper presses send, so nothing here says it was sent. */
export function RemindScreen({ route, navigation }: Props<"Remind">) {
  const { party } = route.params;
  const { t, o, money, day } = useI18n();
  const { shop } = useSession();
  const { c } = useTheme();
  const toast = useToast();
  const details = useShopDetails();
  const [message, setMessage] = useState(() => t("customer.remind.text", {
    name: party.name, shop: shop.name, balance: money(party.balance), promise: party.due_date && isPast(party.due_date) ? t("customer.remind.promise", { date: day(party.due_date) }) : "",
  }));
  const log = useSave((channel: "whatsapp" | "sms") => api("POST", `customers/${party.id}/reminders`, { channel }));
  const send = useSave(() => api<{ data: { sms: "sent" | "unknown" } }>("POST", `customers/${party.id}/sms`), {
    onSuccess: ({ data }) => { toast(t(data.sms === "sent" ? "customer.remind.sent" : "customer.remind.unknown")); navigation.goBack(); },
  });
  if (!party.phone) {
    return <Page padded><Txt size="large">{t("customer.remind.no_phone")}</Txt><Button look="primary" label={t("customer.edit")} onPress={() => navigation.replace("CustomerForm", { party })} /></Page>;
  }
  const open = async (channel: "whatsapp" | "sms") => {
    const text = encodeURIComponent(message);
    try { await Linking.openURL(channel === "whatsapp" ? `https://wa.me/88${party.phone}?text=${text}` : `sms:+88${party.phone}?body=${text}`); } catch { return toast(o("open.failed")); }
    log.mutate(channel);
    navigation.goBack();
  };
  return (
    <Page padded>
      {details.data?.sms && (
        <View style={{ gap: 8, paddingBottom: 18, borderBottomWidth: 1, borderColor: c.line }}>
          <Button large look="primary" label={t("customer.remind.now")} busy={send.isPending} onPress={() => send.mutate()} />
          <Txt tone="ink2">{t("customer.remind.now.hint")}</Txt>
          <ErrorNote error={send.error} />
        </View>
      )}
      <Field multiline label={t("customer.remind.message")} hint={t("customer.remind.lead")} value={message} onChange={setMessage} style={{ minHeight: 140, textAlignVertical: "top" }} />
      <View style={{ flexDirection: "row", gap: 10 }}>
        <Button large look={details.data?.sms ? "plain" : "primary"} label="WhatsApp" onPress={() => void open("whatsapp")} style={{ flex: 1 }} />
        <Button large label={t("customer.remind.sms")} onPress={() => void open("sms")} style={{ flex: 1 }} />
      </View>
    </Page>
  );
}

export function CustomerFormScreen({ route, navigation }: Props<"CustomerForm">) {
  const { party, name = "", forBill } = route.params ?? {};
  const { t } = useI18n();
  const toast = useToast();
  const { change } = useTill();
  const [form, setForm] = useState({
    name: party?.name ?? name, phone: party?.phone ?? "", address: party?.address ?? "", note: party?.note ?? "",
    credit_limit: party?.credit_limit?.replace(/\.00$/, "") ?? "", opening_balance: "", due_date: party?.due_date ?? "",
  });
  const set = (field: keyof typeof form) => (value: string) => setForm((f) => ({ ...f, [field]: value }));
  const save = useSave(async () => {
    try {
      return (await api<{ data: Party }>(party ? "PATCH" : "POST", party ? `customers/${party.id}` : "customers", {
        name: form.name.trim(), phone: form.phone.trim() || null, address: form.address.trim() || null, note: form.note.trim() || null,
        credit_limit: form.credit_limit ? parseNumber(form.credit_limit) : null, due_date: form.due_date || null,
        ...(!party && { opening_balance: form.opening_balance ? parseNumber(form.opening_balance) : null }),
      })).data;
    } catch (error) {
      if (!isUnreachable(error) || !forBill) throw error;
      // At the till the sale itself can carry a new customer, known by the mobile number.
      const phone = normalizePhone(form.phone);
      if (!phone || form.opening_balance || form.credit_limit) throw new ApiError(0, "offline_customer", "");
      return draftCustomer({ name: form.name.trim(), phone });
    }
  }, {
    onSuccess: (saved) => {
      toast(t("common.saved"));
      if (!forBill) return navigation.goBack();
      change({ customer: saved });
      navigation.pop(2);
    },
  });
  const error = useFieldError(save.error);
  const existing = save.error instanceof ApiError && save.error.code === "party_exists" ? save.error.details : null;
  const invalid = [form.credit_limit, form.opening_balance].some((v) => v !== "" && parseNumber(v) === null);
  return (
    <Page padded footer={
      <>
        <ErrorNote error={save.error} />
        {existing && !forBill && <Button label={t("party.open_existing", { name: existing.name })} onPress={() => navigation.replace("Customer", { id: existing.id, name: existing.name })} />}
        <Button large look="primary" label={t("common.save")} busy={save.isPending} disabled={!form.name.trim() || invalid} onPress={() => save.mutate()} />
      </>
    }>
      <Field autoFocus={!party} label={t("common.name")} value={form.name} onChange={set("name")} maxLength={120} error={error("name")} />
      <Field optional label={t("common.phone")} hint={t("auth.phone.hint")} keyboardType="phone-pad" value={form.phone} onChange={set("phone")} error={error("phone")} />
      {!party && <NumberField optional label={t("customer.opening")} value={form.opening_balance} onChange={set("opening_balance")} error={error("opening_balance")} />}
      <NumberField optional label={t("customer.limit")} hint={t("customer.limit.hint")} value={form.credit_limit} onChange={set("credit_limit")} error={error("credit_limit")} />
      <DayChoice label={t("customer.due_date")} value={form.due_date} onChange={set("due_date")} />
      <Field optional label={t("common.address")} value={form.address} onChange={set("address")} maxLength={255} />
      <Field optional label={t("common.note")} value={form.note} onChange={set("note")} maxLength={1000} />
    </Page>
  );
}
