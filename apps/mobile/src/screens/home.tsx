import { useQuery } from "@tanstack/react-query";
import CalendarClock from "lucide-react-native/icons/calendar-clock";
import Check from "lucide-react-native/icons/check";
import ChevronRight from "lucide-react-native/icons/chevron-right";
import ClipboardCheck from "lucide-react-native/icons/clipboard-check";
import Clock from "lucide-react-native/icons/clock";
import HandCoins from "lucide-react-native/icons/hand-coins";
import PackagePlus from "lucide-react-native/icons/package-plus";
import ReceiptText from "lucide-react-native/icons/receipt-text";
import ShoppingBasket from "lucide-react-native/icons/shopping-basket";
import TriangleAlert from "lucide-react-native/icons/triangle-alert";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { Daily, Flow, Method, ProfitLoss, TopProduct } from "@web/api";
import { dhakaDate } from "@web/date";
import { fromPaisa, isZero, paisa } from "@web/money";
import type { StringKey } from "@web/strings";
import { api, isUnreachable } from "../api";
import { useI18n } from "../i18n";
import { useGo } from "../nav";
import { useSession, useShopDetails } from "../session";
import { ShopFace } from "../shop-logo";
import { useTheme } from "../theme";
import { Avatar, Button, Choice, Group, Heading, IconTile, Line, LoadError, Loading, Page, Row, Tag, Txt } from "../ui";

type Dashboard = {
  date: string; low_stock: number; expiring: number; promised_today?: number; to_review?: number; sales_count?: number;
  recent?: { id: string; number: string; status: string; total: string; due: string; occurred_at: string; customer: string | null; products: string[] }[];
  today?: ProfitLoss; daily?: Daily[]; money_flow?: Flow[]; top_products?: TopProduct[];
  position?: { money: Record<Method, string>; receivable: string; payable: string; stock_value: string; with_couriers: string; wages_owed: string };
};

export function HomeScreen() {
  const { t, o, money, longDay, quantity, unit, time, products } = useI18n();
  const { c } = useTheme();
  const { shop, branch, can } = useSession();
  const go = useGo();
  const insets = useSafeAreaInsets();
  const [scope, setScope] = useState<"here" | "all">("here");
  const [pulled, setPulled] = useState(false);
  const view = useQuery({ queryKey: ["dashboard", scope], placeholderData: (previous) => previous, queryFn: () => api<{ data: Dashboard }>("GET", `dashboard?branches=${scope}`).then((r) => r.data) });
  const data = view.data;
  const refresh = async () => { setPulled(true); await view.refetch(); setPulled(false); };

  const top = (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingTop: insets.top + 14, paddingHorizontal: 16, paddingBottom: 16 }}>
      <Pressable accessibilityRole="button" accessibilityLabel={t(can("manage_shop") ? "profile.open" : "profile.title")} hitSlop={8} onPress={() => go.navigate("Profile")}><ShopFace size={48} /></Pressable>
      <View style={{ flex: 1 }}>
        <Txt accessibilityRole="header" size="title" w="bold" numberOfLines={1}>{shop.name}</Txt>
        <Txt tone="ink2">{longDay(data?.date ?? dhakaDate())}</Txt>
      </View>
    </View>
  );
  if (!data) {
    return (
      <Page>
        {top}
        {view.error ? <><LoadError error={view.error} retry={() => view.refetch()} />{isUnreachable(view.error) && can("sell") && <Button large look="primary" label={t("offline.pos")} onPress={() => go.navigate("Main", { screen: "Sell" })} style={{ marginHorizontal: 20 }} />}</> : <Loading />}
      </Page>
    );
  }
  const actions = [
    can("sell") && { label: o("home.sell"), Icon: ShoppingBasket, open: () => go.navigate("Main", { screen: "Sell" }) },
    can("collect_due") && { label: o("home.baki"), Icon: HandCoins, open: () => go.navigate("Main", { screen: "Baki" }) },
    can("sell") && { label: o("home.sales"), Icon: ReceiptText, open: () => go.navigate("Sales") },
    can("manage_products") && { label: o("home.goods"), Icon: PackagePlus, open: () => go.navigate("ProductForm") },
  ].filter((action) => !!action);
  const alerts = ([
    ["home.promised", data.promised_today, CalendarClock, () => go.navigate("Main", { screen: "Baki", params: { filter: "promised" } })],
    ["home.to_review", data.to_review, ClipboardCheck, () => go.navigate("Sales", { status: "review" })],
    ["home.low_stock", data.low_stock, TriangleAlert, () => go.navigate("Main", { screen: "Products", params: { filter: "low" } })],
    ["home.expiring", data.expiring, Clock, undefined],
  ] as const).filter(([, number]) => !!number);
  const { position } = data;
  const received = data.money_flow?.filter((f) => !isZero(f.received)) ?? [];
  const holdings: { label: string; value: string; tone?: "khata"; open?: () => void }[] = position ? [
    { label: t("home.receivable"), value: position.receivable, tone: isZero(position.receivable) ? undefined : "khata", open: can("collect_due") ? () => go.navigate("Main", { screen: "Baki" }) : undefined },
    { label: t("home.payable"), value: position.payable },
    { label: t("home.cash"), value: position.money.cash },
    ...(["bkash", "nagad", "bank"] as const).filter((m) => !isZero(position.money[m])).map((m) => ({ label: t(`method.${m}` as StringKey), value: position.money[m] })),
    { label: t("home.stock_value"), value: position.stock_value, open: () => go.navigate("Main", { screen: "Products" }) },
    ...(isZero(position.with_couriers) ? [] : [{ label: t("home.with_couriers"), value: position.with_couriers }]),
    ...(isZero(position.wages_owed) ? [] : [{ label: t(position.wages_owed.startsWith("-") ? "home.wages_ahead" : "home.wages_owed"), value: position.wages_owed.replace("-", "") }]),
  ] : [];

  return (
    <Page refresh={{ busy: pulled, run: () => void refresh() }}>
      {top}
      {branch && <View style={{ paddingBottom: 14 }}><Choice slide value={scope} onChange={setScope} options={[{ value: "here", label: branch.name }, { value: "all", label: t("branch.all") }]} /></View>}
      {data.today && <TodaySum today={data.today} salesCount={data.sales_count ?? 0} />}
      <View style={{ flexDirection: "row", paddingHorizontal: 10, paddingTop: 18 }}>
        {actions.map(({ label, Icon, open }, i) => (
          <Pressable key={label} accessibilityRole="button" onPress={open} android_ripple={{ color: c.ripple, borderless: true, radius: 52 }} style={{ flex: 1, alignItems: "center", gap: 7, paddingVertical: 4 }}>
            <View style={{ width: 58, height: 58, borderRadius: 20, alignItems: "center", justifyContent: "center", backgroundColor: i === 0 ? c.brand : c.sheet }}><Icon size={25} color={i === 0 ? c.onBrand : c.brandInk} /></View>
            <Txt size="small" w="medium" numberOfLines={1}>{label}</Txt>
          </Pressable>
        ))}
      </View>
      <SetupSteps />
      {alerts.length > 0 && (
        <Group style={{ marginTop: 18 }}>
          {alerts.map(([key, number, Icon, open], i) => (
            <Row key={key} last={i === alerts.length - 1} onPress={open} style={{ minHeight: 62 }}>
              <IconTile tone="amber" size={40}><Icon size={20} color={c.amber} /></IconTile>
              <Txt w="medium" style={{ flex: 1 }}>{t(key, { count: number! })}</Txt>
              {open && <ChevronRight size={18} color={c.ink3} />}
            </Row>
          ))}
        </Group>
      )}
      {data.daily && <DailyChart days={data.daily} />}
      {data.recent && (
        <>
          <Heading action={t("home.view_all")} onAction={() => go.navigate("Sales")}>{t("home.recent")}</Heading>
          <Group>
            {data.recent.length === 0 && <Txt tone="ink2" style={{ padding: 20 }}>{t("home.none_today")}</Txt>}
            {data.recent.map((sale, i) => (
              <Row key={sale.id} last={i === data.recent!.length - 1} onPress={() => go.navigate("Sale", { id: sale.id })}>
                {sale.customer ? <Avatar name={sale.customer} /> : <IconTile><ShoppingBasket size={20} color={c.ink3} /></IconTile>}
                <View style={{ flex: 1 }}><Txt w="medium" numberOfLines={1}>{sale.customer ?? products(sale.products)}</Txt><Txt size="small" tone="ink3">{time(sale.occurred_at)}</Txt></View>
                <View style={{ alignItems: "flex-end", gap: 2 }}>
                  <Txt num w="semibold" tone={sale.status === "reversed" ? "ink3" : "ink"} style={sale.status === "reversed" && { textDecorationLine: "line-through" }}>{money(sale.total)}</Txt>
                  {sale.status === "reversed" ? <Tag>{t("receipt.cancelled")}</Tag> : !isZero(sale.due) && <Tag tone="khata">{`${t("receipt.due")} ${money(sale.due)}`}</Tag>}
                </View>
              </Row>
            ))}
          </Group>
        </>
      )}
      {holdings.length > 0 && (
        <>
          <Heading>{t("home.position")}</Heading>
          <Group>{holdings.map((line, i) => <Line key={line.label} last={i === holdings.length - 1} label={line.label} value={money(line.value)} tone={line.tone} onPress={line.open} />)}</Group>
        </>
      )}
      {received.length > 0 && (
        <>
          <Heading>{t("home.received")}</Heading>
          <Group>{received.map((f, i) => <Line key={f.method} last={i === received.length - 1} label={t(`method.${f.method}` as StringKey)} value={money(f.received)} tone="green" />)}</Group>
        </>
      )}
      {!!data.top_products?.length && (
        <>
          <Heading>{t("home.top")}</Heading>
          <Group>
            {data.top_products.map((row, i) => (
              <Row key={row.variant_id + row.unit} last={i === data.top_products!.length - 1}>
                <Avatar name={row.name} />
                <View style={{ flex: 1 }}><Txt w="medium" numberOfLines={1}>{row.name}</Txt><Txt num size="small" tone="ink3">{quantity(row.quantity)} {unit(row.unit)}</Txt></View>
                <Txt num w="semibold">{money(row.amount)}</Txt>
              </Row>
            ))}
          </Group>
        </>
      )}
    </Page>
  );
}

/** The day's profit, with the sum that leads to it below, so sales are never mistaken for profit. */
function TodaySum({ today, salesCount }: { today: ProfitLoss; salesCount: number }) {
  const { t, money } = useI18n();
  const { c } = useTheme();
  const vat = useShopDetails().data?.vat_rate;
  const costs = fromPaisa(paisa(today.expenses) + paisa(today.stock_loss) + paisa(today.cash_difference));
  const loss = today.net_profit.startsWith("-");
  const row = (label: string, value: string, sign = "") => (
    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: 5 }}>
      <Txt style={{ color: c.onHero2 }}>{label}</Txt>
      <Txt num w="semibold" style={{ color: c.onHero }}>{!isZero(value) && sign}{money(value)}</Txt>
    </View>
  );
  return (
    <View style={{ marginHorizontal: 16, borderRadius: 26, backgroundColor: c.hero, paddingHorizontal: 20, paddingTop: 18, paddingBottom: 14 }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
        <Txt w="medium" style={{ color: c.onHero2 }}>{t(loss ? "home.net.loss" : "home.net")}</Txt>
        <View style={{ backgroundColor: c.heroLine, borderRadius: 12, paddingHorizontal: 10, paddingVertical: 2 }}><Txt size="small" w="medium" style={{ color: c.onHero }}>{t(vat ? "home.sales_count.vat" : "home.sales_count", { count: salesCount })}</Txt></View>
      </View>
      <Txt num size="hero" w="bold" numberOfLines={1} adjustsFontSizeToFit style={{ color: loss ? c.heroRed : c.heroGreen }}>{money(today.net_profit.replace("-", ""))}</Txt>
      <View style={{ borderTopWidth: 1, borderColor: c.heroLine, marginTop: 10, paddingTop: 8 }}>
        {row(t("home.sales"), today.net_sales)}
        {row(t("home.cost"), today.cost_of_goods, "−")}
        {row(t("home.expenses"), costs, "−")}
      </View>
    </View>
  );
}

/** Net sales of the last days. A tap on a day reads it out below the title. */
function DailyChart({ days }: { days: Daily[] }) {
  const { t, money, day } = useI18n();
  const { c } = useTheme();
  const [chosen, setChosen] = useState(days.length - 1);
  const top = Math.max(1, ...days.map((d) => Number(d.net_sales)));
  const at = days[Math.min(chosen, days.length - 1)];
  if (!at) return null;
  return (
    <Group style={{ marginTop: 18, padding: 18 }}>
      <Txt accessibilityRole="header" tone="ink2" w="medium">{t("home.last14")}</Txt>
      <View style={{ flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", gap: 12 }}>
        <Txt num size="figure" w="bold">{money(at.net_sales)}</Txt>
        <View style={{ alignItems: "flex-end" }}><Txt size="small" tone="ink3">{day(at.date)}</Txt><Txt num size="small" w="medium" tone={at.gross_profit.startsWith("-") ? "khata" : "green"}>{t("home.profit_day")} {money(at.gross_profit)}</Txt></View>
      </View>
      <View style={{ flexDirection: "row", height: 112, marginTop: 14, marginHorizontal: -2 }}>
        {days.map((d, i) => (
          <Pressable key={d.date} accessibilityRole="button" accessibilityLabel={`${day(d.date)}: ${money(d.net_sales)}`} onPress={() => setChosen(i)} style={{ flex: 1, justifyContent: "flex-end", paddingHorizontal: 2.5 }}>
            <View style={{ height: Math.max(5, (Number(d.net_sales) / top) * 112), backgroundColor: i === chosen ? c.brand : c.sunk, borderRadius: 6 }} />
          </Pressable>
        ))}
      </View>
      <View style={{ flexDirection: "row", justifyContent: "space-between", paddingTop: 6 }}><Txt size="small" tone="ink3">{day(days[0].date)}</Txt><Txt size="small" tone="ink3">{day(days.at(-1)!.date)}</Txt></View>
    </Group>
  );
}

function SetupSteps() {
  const { t } = useI18n();
  const { c } = useTheme();
  const { can } = useSession();
  const go = useGo();
  const setup = useShopDetails().data?.setup;
  if (!can("manage_shop") || !setup || Object.values(setup).every(Boolean)) return null;
  const steps = [
    { done: setup.product, label: t("home.step.product"), open: () => go.navigate("ProductForm") },
    { done: setup.customer, label: t("home.step.customer"), open: () => go.navigate("CustomerForm") },
    { done: setup.sale, label: t("home.step.sale"), open: () => go.navigate("Main", { screen: "Sell" }) },
  ];
  return (
    <>
      <Heading>{t("home.start")}</Heading>
      <Group>
        {steps.map((step, i) => (
          <Row key={step.label} last={i === 2} onPress={step.done ? undefined : step.open} style={{ minHeight: 60 }}>
            <View style={{ width: 28, height: 28, borderRadius: 14, alignItems: "center", justifyContent: "center", backgroundColor: step.done ? c.greenSoft : "transparent", borderWidth: step.done ? 0 : 2, borderColor: c.lineStrong }}>{step.done && <Check size={17} color={c.green} />}</View>
            <Txt w={step.done ? "regular" : "medium"} tone={step.done ? "ink3" : "ink"} style={{ flex: 1 }}>{step.label}</Txt>
            {!step.done && <ChevronRight size={18} color={c.ink3} />}
          </Row>
        ))}
      </Group>
    </>
  );
}
