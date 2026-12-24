import X from "lucide-react-native/icons/x";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ComponentRef, type ReactNode } from "react";
import { ActivityIndicator, Keyboard, KeyboardAvoidingView, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View, type PressableProps, type StyleProp, type TextInputProps, type TextProps, type TextStyle, type ViewStyle } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { dhakaDate } from "@web/date";
import { parseNumber } from "@web/money";
import type { StringKey } from "@web/strings";
import { ApiError } from "./api";
import { useI18n } from "./i18n";
import { fonts, useTheme, type Colours, type Weight } from "./theme";

/** Sizes and line heights. Bangla letters reach higher and lower than Latin ones, so lines are open. */
const sizes = { small: [14, 20], body: [16, 24], large: [18, 26], title: [22, 31], figure: [26, 35], total: [34, 44] } as const;
export type Tone = "ink" | "ink2" | "ink3" | "brandInk" | "green" | "khata" | "amber" | "onBrand" | "sheet";
type TxtProps = TextProps & { size?: keyof typeof sizes; w?: Weight; tone?: Tone; right?: boolean; num?: boolean };
export function Txt({ size = "body", w = "regular", tone = "ink", right, num, style, ...rest }: TxtProps) {
  const { c } = useTheme();
  return <Text maxFontSizeMultiplier={1.4} {...rest} style={[{ fontSize: sizes[size][0], lineHeight: sizes[size][1], fontFamily: fonts[w], color: c[tone] }, right && { textAlign: "right" }, num && { fontVariant: ["tabular-nums"] }, style]} />;
}

type Look = "primary" | "plain" | "danger" | "quiet";
export function Button({ label, look = "plain", busy, icon, large, style, disabled, ...rest }: Omit<PressableProps, "style" | "children"> & { label: string; look?: Look; busy?: boolean; icon?: ReactNode; large?: boolean; style?: StyleProp<ViewStyle> }) {
  const { c } = useTheme();
  const { t } = useI18n();
  const off = busy || disabled;
  const back = { primary: c.brand, plain: c.sheet, danger: c.khata, quiet: "transparent" }[look];
  return (
    <View style={[styles.clip, { opacity: off ? 0.5 : 1 }, look === "plain" && { borderWidth: 1, borderColor: c.lineStrong }, style]}>
      <Pressable accessibilityRole="button" accessibilityState={{ disabled: !!off, busy }} android_ripple={{ color: c.ripple }} {...rest} disabled={off}
        style={[styles.button, { backgroundColor: back, minHeight: large ? 56 : 48 }]}>
        {icon}
        <Txt size={large ? "large" : "body"} w={look === "primary" || look === "danger" ? "semibold" : "medium"} tone={({ primary: "onBrand", plain: "ink", danger: "sheet", quiet: "brandInk" } as const)[look]} style={{ textAlign: "center", flexShrink: 1 }}>
          {busy ? t("common.saving") : label}
        </Txt>
      </Pressable>
    </View>
  );
}

/** A line of a list that opens something. */
export function Row({ onPress, children, style, last, ...rest }: Omit<PressableProps, "style" | "children"> & { children: ReactNode; style?: StyleProp<ViewStyle>; last?: boolean }) {
  const { c } = useTheme();
  return (
    <Pressable accessibilityRole={onPress ? "button" : undefined} android_ripple={onPress ? { color: c.ripple } : undefined} onPress={onPress} disabled={!onPress} {...rest}
      style={[styles.row, { backgroundColor: c.sheet, borderBottomWidth: last ? 0 : StyleSheet.hairlineWidth, borderColor: c.lineStrong }, style]}>
      {children}
    </Pressable>
  );
}

export function IconButton({ label, children, style, ...rest }: Omit<PressableProps, "style" | "children"> & { label: string; children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const { c } = useTheme();
  return <Pressable accessibilityRole="button" accessibilityLabel={label} hitSlop={6} android_ripple={{ color: c.ripple, borderless: true, radius: 24 }} {...rest} style={[styles.icon, style]}>{children}</Pressable>;
}

type InputProps = Omit<TextInputProps, "value" | "onChangeText" | "onChange" | "style"> & { value: string; onChange: (value: string) => void; bad?: boolean; big?: boolean; style?: StyleProp<TextStyle> };
/**
 * `selectTextOnFocus` is done here. React Native's own selects again at the next layout, which can come after the first digit,
 * and the second digit then replaces the first: 300 becomes 00.
 */
export function Input({ value, onChange, bad, big, style, onFocus, onBlur, selectTextOnFocus, ...rest }: InputProps) {
  const { c, isDark } = useTheme();
  const [focused, setFocused] = useState(false);
  const box = useRef<ComponentRef<typeof TextInput>>(null);
  return (
    <TextInput {...rest} ref={box} value={value} onChangeText={onChange} onFocus={(e) => { setFocused(true); if (selectTextOnFocus && value) box.current?.setSelection?.(0, value.length); onFocus?.(e); }} onBlur={(e) => { setFocused(false); onBlur?.(e); }}
      placeholderTextColor={c.ink3} selectionColor={c.brand} cursorColor={c.brand} keyboardAppearance={isDark ? "dark" : "light"} maxFontSizeMultiplier={1.4}
      style={[styles.input, { backgroundColor: c.sheet, color: c.ink, borderColor: bad ? c.khata : focused ? c.brand : c.lineStrong, fontFamily: fonts[big ? "semibold" : "regular"], fontSize: big ? 26 : 17, minHeight: big ? 60 : 50, minWidth: 0 }, style]} />
  );
}

type FieldProps = InputProps & { label: string; hint?: string; error?: string; optional?: boolean; end?: ReactNode };
export function Field({ label, hint, error, optional, end, ...rest }: FieldProps) {
  const { t } = useI18n();
  const note = error ?? hint;
  return (
    <View>
      <Txt w="medium" style={{ marginBottom: 4 }}>{label}{optional && <Txt tone="ink3">{`  (${t("common.optional")})`}</Txt>}</Txt>
      <View style={{ flexDirection: "row", gap: 8 }}>
        <Input accessibilityLabel={label} bad={!!error} {...rest} style={[{ flex: 1 }, rest.style]} />
        {end}
      </View>
      {note && <Txt size="small" tone={error ? "khata" : "ink2"} style={{ marginTop: 3 }}>{note}</Txt>}
    </View>
  );
}

/** Accepts Bangla or English digits. The parent keeps what was typed and reads it with parseNumber. */
export function NumberField({ decimals = 2, error, ...rest }: FieldProps & { decimals?: number }) {
  const { t } = useI18n();
  const bad = rest.value !== "" && parseNumber(rest.value, decimals) === null;
  return <Field keyboardType="decimal-pad" autoComplete="off" selectTextOnFocus {...rest} error={error ?? (bad ? t("error.number") : undefined)} />;
}

/** A row of choices where one is always selected. */
export function Choice<T extends string>({ label, value, options, onChange, slide }: { label?: string; value: T; options: { value: T; label: string }[]; onChange: (value: T) => void; slide?: boolean }) {
  const { c } = useTheme();
  const buttons = options.map((option) => {
    const chosen = option.value === value;
    return (
      <View key={option.value} style={[styles.clip, { borderWidth: 1, borderColor: chosen ? c.brand : c.lineStrong }]}>
        <Pressable accessibilityRole="radio" accessibilityState={{ checked: chosen }} android_ripple={{ color: c.ripple }} onPress={() => onChange(option.value)} style={[styles.chip, { backgroundColor: chosen ? c.brandSoft : c.sheet }]}>
          <Txt w={chosen ? "semibold" : "medium"} tone={chosen ? "brandInk" : "ink"}>{option.label}</Txt>
        </Pressable>
      </View>
    );
  });
  return (
    <View accessibilityRole="radiogroup">
      {label && <Txt w="medium" style={{ marginBottom: 4 }}>{label}</Txt>}
      {slide ? <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 8, paddingHorizontal: 16 }}>{buttons}</ScrollView>
        : <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>{buttons}</View>}
    </View>
  );
}

/** A promised day, counted from today. A day set earlier stays as a choice of its own. */
export function DayChoice({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  const { t, o, day } = useI18n();
  const [kept] = useState(value);
  const days = [7, 15, 30].map((count) => ({ value: dhakaDate(count), label: `${t("common.in_days", { count })}, ${day(dhakaDate(count))}` }));
  const old = kept && !days.some((d) => d.value === kept) ? [{ value: kept, label: `${o("date.kept")}, ${day(kept)}` }] : [];
  return <Choice label={label} value={value} onChange={onChange} options={[{ value: "", label: o("date.none") }, ...old, ...days]} />;
}

export function Tag({ tone = "neutral", children }: { tone?: "neutral" | "khata" | "amber" | "green"; children: string }) {
  const { c } = useTheme();
  const back = { neutral: c.sunk, khata: c.khataSoft, amber: c.amberSoft, green: c.greenSoft }[tone];
  return <View style={{ backgroundColor: back, borderRadius: 3, paddingHorizontal: 6, alignSelf: "flex-start" }}><Txt size="small" w="medium" tone={tone === "neutral" ? "ink2" : tone}>{children}</Txt></View>;
}

export function ErrorNote({ error }: { error: unknown }) {
  const { c } = useTheme();
  const { errorText } = useI18n();
  if (!error) return null;
  return <View accessibilityRole="alert" style={[styles.note, { backgroundColor: c.khataSoft }]}><Txt w="medium" tone="khata">{errorText(error)}</Txt></View>;
}

/** The message for one field of a rejected form. */
export function useFieldError(error: unknown) {
  const { t } = useI18n();
  return (field: string) => (error instanceof ApiError && error.fields[field] ? t("error.field") : undefined);
}

export function Note({ tone = "amber", children }: { tone?: "amber" | "green"; children: string }) {
  const { c } = useTheme();
  return <View style={[styles.note, { backgroundColor: tone === "amber" ? c.amberSoft : c.greenSoft }]}><Txt w="medium" tone={tone}>{children}</Txt></View>;
}

export function Loading() {
  const { c } = useTheme();
  return <View accessibilityState={{ busy: true }} style={{ padding: 48, alignItems: "center" }}><ActivityIndicator size="large" color={c.brand} /></View>;
}

export function LoadError({ error, retry }: { error: unknown; retry: () => void }) {
  const { errorText, t } = useI18n();
  return <View style={{ padding: 20, gap: 16 }}><Txt size="large" w="medium">{errorText(error)}</Txt><Button label={t("common.retry")} onPress={retry} style={{ alignSelf: "flex-start" }} /></View>;
}

export function Empty({ title, hint, children }: { title: string; hint: string; children?: ReactNode }) {
  return <View style={{ paddingHorizontal: 20, paddingVertical: 40, gap: 6 }}><Txt size="title" w="semibold">{title}</Txt><Txt tone="ink2" style={{ marginBottom: 14 }}>{hint}</Txt>{children}</View>;
}

export function Heading({ children, action, onAction }: { children: string; action?: string; onAction?: () => void }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingTop: 24, paddingBottom: 6 }}>
      <Txt accessibilityRole="header" size="large" w="semibold">{children}</Txt>
      {action && <Pressable accessibilityRole="button" hitSlop={12} onPress={onAction}><Txt w="medium" tone="brandInk">{action}</Txt></Pressable>}
    </View>
  );
}

/** A label on the left and a figure on the right. */
export function Line({ label, value, tone = "ink", strong, onPress }: { label: string; value: string; tone?: Tone; strong?: boolean; onPress?: () => void }) {
  return (
    <Row onPress={onPress} style={{ minHeight: 50, paddingVertical: 10 }}>
      <Txt w={strong ? "semibold" : "regular"} style={{ flex: 1 }}>{label}</Txt>
      <Txt num w="semibold" tone={tone}>{value}</Txt>
    </Row>
  );
}

/** A page that scrolls and keeps its main button above the keyboard. */
export function Page({ children, footer, refresh, padded }: { children: ReactNode; footer?: ReactNode; refresh?: { busy: boolean; run: () => void }; padded?: boolean }) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <KeyboardAvoidingView behavior="padding" keyboardVerticalOffset={insets.top + 56} style={{ flex: 1, backgroundColor: c.page }}>
      <ScrollView keyboardShouldPersistTaps="handled" refreshControl={refresh && <RefreshControl refreshing={refresh.busy} onRefresh={refresh.run} colors={[c.brand]} progressBackgroundColor={c.sheet} />}
        contentContainerStyle={[{ paddingBottom: footer ? 20 : insets.bottom + 24 }, padded && { padding: 16, gap: 18 }]}>
        {children}
      </ScrollView>
      {footer && <Footer>{footer}</Footer>}
    </KeyboardAvoidingView>
  );
}
/** An open keyboard covers the phone's own buttons, so no space has to be left for them. */
function useKeyboardOpen() {
  const [open, setOpen] = useState(() => Keyboard.isVisible());
  useEffect(() => {
    const events = [Keyboard.addListener("keyboardDidShow", () => setOpen(true)), Keyboard.addListener("keyboardDidHide", () => setOpen(false))];
    return () => events.forEach((event) => event.remove());
  }, []);
  return open;
}
export function Footer({ children }: { children: ReactNode }) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const typing = useKeyboardOpen();
  return <View style={{ gap: 10, paddingHorizontal: 16, paddingTop: 12, paddingBottom: (typing ? 0 : insets.bottom) + 12, backgroundColor: c.sheet, borderTopWidth: 1, borderColor: c.line }}>{children}</View>;
}

export function SearchBox({ value, onChange, placeholder, onSubmit, style }: { value: string; onChange: (value: string) => void; placeholder: string; onSubmit?: () => void; style?: StyleProp<ViewStyle> }) {
  const { c } = useTheme();
  const { t } = useI18n();
  return (
    <View style={[{ justifyContent: "center" }, style]}>
      <Input accessibilityLabel={placeholder} placeholder={placeholder} value={value} onChange={onChange} onSubmitEditing={onSubmit} submitBehavior="submit" returnKeyType="search" autoCorrect={false} autoCapitalize="none" style={{ paddingRight: 44 }} />
      {value !== "" && <IconButton label={`${t("common.search")}: ${t("pos.remove")}`} onPress={() => onChange("")} style={{ position: "absolute", right: 2 }}><X size={18} color={c.ink3} /></IconButton>}
    </View>
  );
}

export function useMethodOptions() {
  const { t } = useI18n();
  return (["cash", "bkash", "nagad", "bank"] as const).map((value) => ({ value, label: t(`method.${value}` as StringKey) }));
}

/** What a list asks for only after typing has paused, so a slow connection is not flooded. */
export function useSettled(value: string): string {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value.trim()), 220);
    return () => clearTimeout(timer);
  }, [value]);
  return settled;
}

const Toasts = createContext<(message: string) => void>(() => {});
export const useToast = () => useContext(Toasts);
/** One short message at the bottom. The next one replaces it. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const [message, setMessage] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const show = useCallback((next: string) => {
    clearTimeout(timer.current);
    setMessage(next);
    timer.current = setTimeout(() => setMessage(null), 3200);
  }, []);
  return (
    <Toasts value={show}>
      {children}
      {message && (
        <View pointerEvents="none" style={{ position: "absolute", left: 16, right: 16, bottom: insets.bottom + 84, alignItems: "center" }}>
          <View accessibilityLiveRegion="polite" style={{ backgroundColor: c.ink, borderRadius: 8, paddingHorizontal: 16, paddingVertical: 10, elevation: 6 }}><Txt w="medium" style={{ color: c.page }}>{message}</Txt></View>
        </View>
      )}
    </Toasts>
  );
}

export const ruled = (c: Colours): ViewStyle => ({ borderTopWidth: 1, borderBottomWidth: 1, borderColor: c.line, backgroundColor: c.sheet });

const styles = StyleSheet.create({
  clip: { borderRadius: 6, overflow: "hidden" },
  button: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, paddingHorizontal: 16, paddingVertical: 8 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 60, paddingHorizontal: 16, paddingVertical: 8 },
  icon: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  input: { borderWidth: 1, borderRadius: 6, paddingHorizontal: 12, paddingVertical: 8 },
  chip: { minHeight: 44, paddingHorizontal: 14, justifyContent: "center" },
  note: { borderRadius: 6, paddingHorizontal: 12, paddingVertical: 9 },
});
