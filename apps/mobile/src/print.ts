import * as Print from "expo-print";
import type { Sale } from "@web/api";
import { fromPaisa, isZero, paisa } from "@web/money";
import type { StringKey } from "@web/strings";
import type { useI18n } from "./i18n";

type I18n = ReturnType<typeof useI18n>;
const safe = (text: string) => text.replace(/[&<>"']/g, (sign) => `&#${sign.charCodeAt(0)};`);

/** The receipt as a page for Android's own print window, which also saves it as a PDF. */
export function receiptPage(sale: Sale, { t, money, quantity, unit, day, fullDay, time }: Pick<I18n, "t" | "money" | "quantity" | "unit" | "day" | "fullDay" | "time">, logo: string | null = null): string {
  const row = (left: string, right: string, look = "") => `<div class="row ${look}"><span>${safe(left)}</span><span>${safe(right)}</span></div>`;
  const discount = fromPaisa(paisa(sale.item_discount) + paisa(sale.invoice_discount));
  const { shop } = sale;
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><style>
@page{margin:4mm}body{font:12px/1.5 "Noto Sans Bengali",sans-serif;color:#000;max-width:76mm;margin:0 auto}h1{font-size:17px;margin:0}header,footer{text-align:center}
.row{display:flex;justify-content:space-between;gap:8px}.box{border-top:1px dashed #000;margin-top:6px;padding-top:6px}.big{font-size:16px;font-weight:700}.strong{font-weight:700}p{margin:0}header img{max-width:44mm;max-height:16mm;margin-bottom:4px}
</style></head><body><header>${logo ? `<img src="${safe(logo)}" alt="">` : ""}<h1>${safe(shop.name)}</h1>${[shop.branch, shop.address, shop.phone, shop.vat_number && `BIN: ${shop.vat_number}`].filter((line): line is string => !!line).map((line) => `<p>${safe(line)}</p>`).join("")}
${sale.status === "reversed" ? `<p class="big">${safe(t("receipt.cancelled"))}</p>` : ""}</header>
<div class="box">${row(sale.number, `${day(sale.occurred_at)}, ${time(sale.occurred_at)}`)}${row(t("pos.customer"), sale.customer?.name ?? t("common.walkin"))}${row(t("receipt.served"), sale.seller ?? sale.cashier)}</div>
<div class="box">${sale.items.map((item) => `<p class="strong">${safe(item.name)}</p>${row(`${quantity(item.quantity)} ${unit(item.unit)} × ${money(item.unit_price)}`, money(item.line_total))}${item.serials.length ? `<p>${safe(`${t("serial.numbers")}: ${item.serials.join(", ")}`)}</p>` : ""}${item.warranty_until ? `<p>${safe(t("warranty.until", { date: fullDay(item.warranty_until) }))}</p>` : ""}`).join("")}</div>
<div class="box">${isZero(discount) ? "" : row(t("receipt.subtotal"), money(sale.subtotal)) + row(t("pos.discount"), `−${money(discount)}`)}${row(t("common.total"), money(sale.total), "big")}${sale.vat && !isZero(sale.vat) ? row(t("vat.included"), money(sale.vat)) : ""}
${sale.payments.map((p) => row(`${t(`method.${p.method}` as StringKey)}${p.reference ? ` (${p.reference})` : ""}`, money(p.amount))).join("")}${isZero(sale.due) ? "" : row(t("receipt.due"), money(sale.due), "strong")}${isZero(sale.change) ? "" : row(t("pos.change"), money(sale.change))}
${sale.returns.map((back) => row(`${t("return.on_receipt")} ${back.number}, ${day(back.occurred_at)}`, `−${money(back.total)}`)).join("")}</div>
${sale.instalments.length ? `<div class="box"><p class="strong">${safe(t("plan.on_receipt"))}</p>${sale.instalments.map((part) => row(fullDay(part.due_on), money(part.amount))).join("")}</div>` : ""}
<footer class="box">${safe(t("receipt.thanks"))}</footer></body></html>`;
}

export const printReceipt = (sale: Sale, i18n: I18n, logo: string | null) => Print.printAsync({ html: receiptPage(sale, i18n, logo) });
