import { useQuery } from "@tanstack/react-query";
import Check from "lucide-react-native/icons/check";
import ChevronRight from "lucide-react-native/icons/chevron-right";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { Daily, Flow, Method, ProfitLoss, TopProduct } from "@web/api";
import { fromPaisa, isZero, paisa } from "@web/money";
import type { StringKey } from "@web/strings";
import { api, isUnreachable } from "../api";
import { useI18n } from "../i18n";
import { useGo } from "../nav";
import { useSession, useShopDetails } from "../session";
import { useTheme } from "../theme";
import { Button, Choice, Heading, Line, LoadError, Loading, Page, Row, ruled, Tag, Txt } from "../ui";

type Dashboard = {
  date: string; low_stock: number; expiring: number; promised_today?: number; to_review?: number; sales_count?: number;
  recent?: { id: string; number: string; status: string; total: string; due: string; occurred_at: string; customer: string | null; products: string[] }[];
  today?: ProfitLoss; daily?: Daily[]; money_flow?: Flow[]; top_products?: TopProduct[];
  position?: { money: Record<Method, string>; receivable: string; payable: string; stock_value: string; with_couriers: string; wages_owed: string };
};

export function HomeScreen() {
  const { t, money, longDay, count, quantity, unit, time, products } = useI18n();
  const { c } = useTheme();
  const { shop, branch, can } = useSession();
  const go = useGo();
  const insets = useSafeAreaInsets();
  const [scope, setScope] = useState<"here" | "all">("here");
  const [pulled, setPulled] = useState(false);
  const view = useQuery({ queryKey: ["dashboard", scope], placeholderData: (previous) => previous, queryFn: () => api<{ data: Dashboard }>("GET", `dashboard?branches=${scope}`).then((r) => r.data) });
  const data = view.data;
  const refresh = async () => { setPulled(true); await view.refetch(); setPulled(false); };

  if (!data) {
    return (
      <Page>
        <View style={{ paddingTop: insets.top + 16, paddingHorizontal: 16, paddingBottom: 12 }}><Txt size="figure" w="bold">{shop.name}</Txt></View>
        {view.error ? <><LoadError error={view.error} retry={() => view.refetch()} />{isUnreachable(view.error) && can("sell") && <Button large look="primary" label={t("offline.pos")} onPress={() => go.navigate("Main", { screen: "Sell" })} style={{ marginHorizontal: 20 }} />}</> : <Loading />}
      </Page>
    );
  }
  const alerts = [
    ["home.promised", data.promised_today, () => go.navigate("Main", { screen: "Baki", params: { filter: "promised" } })],
    ["home.to_review", data.to_review, () => go.navigate("Sales", { status: "review" })],
    ["home.low_stock", data.low_stock, () => go.navigate("Main", { screen: "Products", params: { filter: "low" } })],
    ["home.expiring", data.expiring, undefined],
  ] as const;
  const { position } = data;

  return (
    <Page refresh={{ busy: pulled, run: () => void refresh() }}>
      <View style={{ paddingTop: insets.top + 16, paddingHorizontal: 16, paddingBottom: 14 }}>
        <Txt tone="ink2" numberOfLines={1}>{shop.name}</Txt>
        <Txt accessibilityRole="header" size="figure" w="bold">{longDay(data.date)}</Txt>
      </View>
      {branch && <View style={{ paddingBottom: 14 }}><Choice slide value={scope} onChange={setScope} options={[{ value: "here", label: branch.name }, { value: "all", label: t("branch.all") }]} /></View>}
      <SetupSteps />
      {data.today && <TodaySum today={data.today} salesCount={data.sales_count ?? 0} />}
      {alerts.map(([key, number, open]) => !!number && (
        <Row key={key} onPress={open} style={{ minHeight: 50, backgroundColor: c.amberSoft }}><Txt w="medium" tone="amber" style={{ flex: 1 }}>{t(key, { count: number })}</Txt>{open && <ChevronRight size={18} color={c.amber} />}</Row>
      ))}
      {data.daily && <DailyChart days={data.daily} />}
      {data.recent && (
        <>
          <Heading action={t("home.view_all")} onAction={() => go.navigate("Sales")}>{t("home.recent")}</Heading>
          <View style={ruled(c)}>
            {data.recent.length === 0 && <Txt tone="ink2" style={{ padding: 16 }}>{t("home.none_today")}</Txt>}
            {data.recent.map((sale, i) => (
              <Row key={sale.id} last={i === data.recent!.length - 1} onPress={() => go.navigate("Sale", { id: sale.id })}>
                <View style={{ flex: 1 }}><Txt w="medium" numberOfLines={1}>{sale.customer ?? products(sale.products)}</Txt><Txt size="small" tone="ink2">{time(sale.occurred_at)}</Txt></View>
                {sale.status === "reversed" ? <Tag>{t("receipt.cancelled")}</Tag> : !isZero(sale.due) && <Tag tone="khata">{`${t("receipt.due")} ${money(sale.due)}`}</Tag>}
                <Txt num w="semibold" tone={sale.status === "reversed" ? "ink3" : "ink"} style={sale.status === "reversed" && { textDecorationLine: "line-through" }}>{money(sale.total)}</Txt>
              </Row>
            ))}
          </View>
        </>
      )}
      {position && (
        <>
          <Heading>{t("home.position")}</Heading>
          <View style={ruled(c)}>
            <Line label={t("home.receivable")} value={money(position.receivable)} tone={isZero(position.receivable) ? "ink" : "khata"} onPress={() => go.navigate("Main", { screen: "Baki" })} />
            <Line label={t("home.payable")} value={money(position.payable)} />
            <Line label={t("home.cash")} value={money(position.money.cash)} />
            {(["bkash", "nagad", "bank"] as const).filter((m) => !isZero(position.money[m])).map((m) => <Line key={m} label={t(`method.${m}` as StringKey)} value={money(position.money[m])} />)}
            <Line label={t("home.stock_value")} value={money(position.stock_value)} onPress={() => go.navigate("Main", { screen: "Products" })} />
            {!isZero(position.with_couriers) && <Line label={t("home.with_couriers")} value={money(position.with_couriers)} />}
            {!isZero(position.wages_owed) && <Line label={t(position.wages_owed.startsWith("-") ? "home.wages_ahead" : "home.wages_owed")} value={money(position.wages_owed.replace("-", ""))} />}
          </View>
        </>
      )}
      {data.money_flow?.some((f) => !isZero(f.received)) && (
        <>
          <Heading>{t("home.received")}</Heading>
          <View style={ruled(c)}>{data.money_flow.filter((f) => !isZero(f.received)).map((f) => <Line key={f.method} label={t(`method.${f.method}` as StringKey)} value={money(f.received)} tone="green" />)}</View>
        </>
      )}
      {!!data.top_products?.length && (
        <>
          <Heading>{t("home.top")}</Heading>
          <View style={ruled(c)}>
            {data.top_products.map((row, i) => (
              <Row key={row.variant_id + row.unit} last={i === data.top_products!.length - 1}>
                <Txt num tone="ink3" style={{ width: 22 }}>{count(i + 1)}</Txt>
                <View style={{ flex: 1 }}><Txt numberOfLines={1}>{row.name}</Txt><Txt num size="small" tone="ink2">{quantity(row.quantity)} {unit(row.unit)}</Txt></View>
                <Txt num w="semibold">{money(row.amount)}</Txt>
              </Row>
            ))}
          </View>
        </>
      )}
    </Page>
  );
}

/** The day written out as a sum, so sales are never mistaken for profit. */
function TodaySum({ today, salesCount }: { today: ProfitLoss; salesCount: number }) {
  const { t, money } = useI18n();
  const { c } = useTheme();
  const vat = useShopDetails().data?.vat_rate;
  const costs = fromPaisa(paisa(today.expenses) + paisa(today.stock_loss) + paisa(today.cash_difference));
  const loss = today.net_profit.startsWith("-");
  const row = (label: string, value: string, sign = "", note?: string) => (
    <View style={{ flexDirection: "row", alignItems: "center", minHeight: 52, paddingHorizontal: 16, borderBottomWidth: 1, borderColor: c.line }}>
      <Txt size="large" tone="ink3" style={{ width: 20 }}>{sign}</Txt>
      <Txt tone="ink2" style={{ flex: 1 }}>{label}{note && <Txt tone="ink3"> ({note})</Txt>}</Txt>
      <Txt num size="large" w="semibold">{money(value)}</Txt>
    </View>
  );
  return (
    <View style={ruled(c)}>
      {row(t("home.sales"), today.net_sales, "", t(vat ? "home.sales_count.vat" : "home.sales_count", { count: salesCount }))}
      {row(t("home.cost"), today.cost_of_goods, "−")}
      {row(t("home.expenses"), costs, "−")}
      <View style={{ flexDirection: "row", alignItems: "center", minHeight: 68, paddingHorizontal: 16, backgroundColor: loss ? c.khataSoft : c.greenSoft }}>
        <Txt size="large" style={{ width: 20 }}>=</Txt>
        <Txt w="medium" style={{ flex: 1 }}>{t(loss ? "home.net.loss" : "home.net")}</Txt>
        <Txt num size="total" w="bold" tone={loss ? "khata" : "green"}>{money(today.net_profit.replace("-", ""))}</Txt>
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
    <View style={{ paddingTop: 24, paddingHorizontal: 16 }}>
      <Txt accessibilityRole="header" size="large" w="semibold">{t("home.last14")}</Txt>
      <Txt num tone="ink2">{day(at.date)}: <Txt num w="semibold">{money(at.net_sales)}</Txt>, {t("home.profit_day")} {money(at.gross_profit)}</Txt>
      <View style={{ flexDirection: "row", height: 132, marginTop: 8, borderBottomWidth: 1, borderColor: c.lineStrong }}>
        {days.map((d, i) => (
          <Pressable key={d.date} accessibilityRole="button" accessibilityLabel={`${day(d.date)}: ${money(d.net_sales)}`} onPress={() => setChosen(i)} style={{ flex: 1, justifyContent: "flex-end", paddingHorizontal: 2 }}>
            <View style={{ height: Math.max(Number(d.net_sales) > 0 ? 3 : 0, (Number(d.net_sales) / top) * 128), backgroundColor: i === chosen ? c.brand : c.lineStrong, borderTopLeftRadius: 2, borderTopRightRadius: 2 }} />
          </Pressable>
        ))}
      </View>
      <View style={{ flexDirection: "row", justifyContent: "space-between", paddingTop: 4 }}><Txt size="small" tone="ink2">{day(days[0].date)}</Txt><Txt size="small" tone="ink2">{day(days.at(-1)!.date)}</Txt></View>
    </View>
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
    <View style={{ paddingBottom: 20 }}>
      <Txt size="large" w="semibold" style={{ paddingHorizontal: 16, paddingBottom: 6 }}>{t("home.start")}</Txt>
      <View style={ruled(c)}>
        {steps.map((step, i) => (
          <Row key={step.label} last={i === 2} onPress={step.done ? undefined : step.open} style={{ minHeight: 52 }}>
            <View style={{ width: 22 }}>{step.done && <Check size={20} color={c.green} />}</View>
            <Txt w={step.done ? "regular" : "medium"} tone={step.done ? "ink3" : "ink"} style={{ flex: 1 }}>{step.label}</Txt>
            {!step.done && <ChevronRight size={18} color={c.ink3} />}
          </Row>
        ))}
      </View>
    </View>
  );
}
