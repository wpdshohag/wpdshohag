import { useQuery } from "@tanstack/react-query";
import Minus from "lucide-react-native/icons/minus";
import Plus from "lucide-react-native/icons/plus";
import X from "lucide-react-native/icons/x";
import { useEffect, useLayoutEffect, useState } from "react";
import { Pressable, View } from "react-native";
import { fromPaisa, lineTotal, parseNumber } from "@web/money";
import { amountOf, setSerials, step, sums, type CartLine } from "../cart";
import { api } from "../api";
import { useI18n } from "../i18n";
import type { Props } from "../nav";
import { ScanButton } from "../scanner";
import { fonts, useTheme } from "../theme";
import { useTill } from "../till-cart";
import { Avatar, Button, Group, IconButton, Input, Page, Txt } from "../ui";
import { cleanSerial } from "./sell";

export function BillScreen({ navigation }: Props<"Bill">) {
  const { t, money, unit } = useI18n();
  const { c } = useTheme();
  const { cart, change, clear } = useTill();
  const { subtotal, total, ready, badDiscount } = sums(cart);
  const empty = cart.lines.length === 0;
  useEffect(() => { if (empty && navigation.isFocused()) navigation.goBack(); }, [empty, navigation]);
  useLayoutEffect(() => navigation.setOptions({ headerRight: () => <Pressable accessibilityRole="button" hitSlop={12} onPress={clear}><Txt w="medium" tone="ink2">{t("pos.clear")}</Txt></Pressable> }), [navigation, clear, t]);

  return (
    <Page footer={
      <>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
          <Txt tone="ink2">{t("pos.discount")}</Txt>
          <Input accessibilityLabel={t("pos.discount")} testID="discount" keyboardType="decimal-pad" selectTextOnFocus placeholder="0" value={cart.discount} onChange={(discount) => change({ discount })} bad={badDiscount} style={{ width: 120, minHeight: 46, textAlign: "right", backgroundColor: c.sunk }} />
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
          <Txt size="large" w="semibold">{t("pos.payable")}</Txt>
          <View style={{ flexDirection: "row", alignItems: "baseline", gap: 8 }}>
            {total !== subtotal && !badDiscount && <Txt num tone="ink3" style={{ textDecorationLine: "line-through" }}>{money(fromPaisa(subtotal))}</Txt>}
            <Txt num size="total" w="bold">{money(fromPaisa(total < 0n ? 0n : total))}</Txt>
          </View>
        </View>
        <Button large look="primary" testID="take-payment" label={t("pos.pay")} disabled={!ready} onPress={() => navigation.navigate("Pay")} />
      </>
    }>
      <Group style={{ marginTop: 6 }}>
        {cart.lines.map((line, i) => {
          const { product } = line;
          const bad = parseNumber(line.quantity, 3) === null;
          return (
            <View key={product.id} style={{ paddingHorizontal: 16, paddingVertical: 14, gap: 10, borderTopWidth: i === 0 ? 0 : 1, borderColor: c.line }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
                <Avatar name={product.name} />
                <View style={{ flex: 1 }}><Txt w="semibold">{product.name}</Txt><Txt num size="small" tone="ink3">{money(product.sale_price)} / {unit(product.unit)}</Txt></View>
                <IconButton label={`${t("pos.remove")}: ${product.name}`} onPress={() => change((now) => ({ lines: now.lines.filter((l) => l.product.id !== product.id) }))} style={{ marginRight: -12 }}><X size={18} color={c.ink3} /></IconButton>
              </View>
              <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                <View style={{ flexDirection: "row", alignItems: "center", borderWidth: 2, borderColor: bad ? c.khata : c.sunk, borderRadius: 16, backgroundColor: c.sunk }}>
                  <IconButton label={`${t("pos.minus")}: ${product.name}`} onPress={() => change((now) => ({ lines: step(now.lines, product.id, -1) }))}><Minus size={18} color={c.ink} /></IconButton>
                  <Input accessibilityLabel={`${t("pos.quantity")}: ${product.name}`} keyboardType="decimal-pad" selectTextOnFocus value={line.quantity}
                    onChange={(quantity) => change((now) => ({ lines: now.lines.map((l) => (l.product.id === product.id ? { ...l, quantity } : l)) }))}
                    style={{ width: 70, minHeight: 42, paddingHorizontal: 4, paddingVertical: 4, textAlign: "center", borderWidth: 0, borderRadius: 12, fontFamily: fonts.semibold }} />
                  <IconButton label={`${t("pos.plus")}: ${product.name}`} onPress={() => change((now) => ({ lines: step(now.lines, product.id, 1) }))}><Plus size={18} color={c.ink} /></IconButton>
                </View>
                <Txt num right size="title" w="bold">{money(fromPaisa(lineTotal(product.sale_price, amountOf(line))))}</Txt>
              </View>
              {product.tracks_serials && <Serials line={line} onChange={(serials) => change((now) => ({ lines: setSerials(now.lines, product.id, serials) }))} />}
            </View>
          );
        })}
      </Group>
    </Page>
  );
}

/** IMEI or serial numbers: typed, scanned, or tapped from those in stock. */
function Serials({ line, onChange }: { line: CartLine; onChange: (serials: string[]) => void }) {
  const { t, count } = useI18n();
  const { c } = useTheme();
  const [text, setText] = useState("");
  const value = line.serials ?? [];
  // Offline there is no list to choose from, and typing the number still works.
  const known = useQuery({ queryKey: ["products", line.product.id, "serials"], retry: false, queryFn: () => api<{ data: string[] }>("GET", `products/${line.product.id}/serials`, undefined, { timeout: 8_000 }).then((r) => r.data) });
  const add = (typed: string) => {
    const next = typed.split(/[\n,;\t]+/).map(cleanSerial).filter((serial) => serial && serial.length <= 60);
    onChange([...new Set([...value, ...next])]);
    setText("");
  };
  const needed = Number(amountOf(line));
  const free = value.length < needed ? (known.data ?? []).filter((serial) => !value.includes(serial)).slice(0, 12) : [];
  const chip = { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 40, paddingHorizontal: 12, borderRadius: 14, borderWidth: 1 } as const;
  return (
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: "row", gap: 8 }}>
        {/* A number typed but not confirmed must not be lost. */}
        <Input accessibilityLabel={`${t("serial.numbers")}: ${line.product.name}`} placeholder={t("serial.numbers")} autoCapitalize="characters" autoCorrect={false} value={text} onChange={setText} onSubmitEditing={() => text.trim() && add(text)} onBlur={() => text.trim() && add(text)} style={{ flex: 1, backgroundColor: c.sunk }} />
        <ScanButton onCode={add} />
      </View>
      <Txt size="small" w={value.length === needed ? "regular" : "medium"} tone={value.length === needed ? "ink2" : "khata"}>{t("serial.count", { needed: count(needed), given: count(value.length) })}</Txt>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {value.map((serial) => <Pressable key={serial} accessibilityRole="button" accessibilityLabel={t("serial.remove", { serial })} onPress={() => onChange(value.filter((s) => s !== serial))} style={[chip, { backgroundColor: c.brandSoft, borderColor: c.brand }]}><Txt num>{serial}</Txt><X size={15} color={c.ink2} /></Pressable>)}
        {free.map((serial) => <Pressable key={serial} accessibilityRole="button" onPress={() => add(serial)} style={[chip, { borderColor: c.lineStrong }]}><Txt num tone="ink2">{serial}</Txt></Pressable>)}
      </View>
    </View>
  );
}
