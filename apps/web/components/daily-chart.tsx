"use client";

import { ChartTable, Columns } from "@/components/columns";
import type { Daily } from "@/lib/api";
import { useI18n } from "@/lib/i18n";

/** Net sales per day, with the profit of the day read beside them. */
export function DailyChart({ days, title }: { days: Daily[]; title: string }) {
  const { t, money, day } = useI18n();
  return (
    <Columns title={<span className="text-lg font-semibold">{title}</span>}
      points={days.map((d) => ({ key: d.date, label: day(d.date), value: Number(d.net_sales), text: money(d.net_sales) }))}
      reading={(i) => <>{day(days[i].date)}: <strong className="font-semibold text-ink">{money(days[i].net_sales)}</strong>, {t("home.profit_day")} {money(days[i].gross_profit)}</>}>
      <ChartTable label={t("home.table")} head={[t("common.date"), t("home.sales"), t("home.profit_day")]} rows={days.map((d) => ({ key: d.date, cells: [day(d.date), money(d.net_sales), money(d.gross_profit)] }))} />
    </Columns>
  );
}
