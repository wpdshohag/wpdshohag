import { useQueryClient } from "@tanstack/react-query";
import { modelName } from "expo-device";
import Eye from "lucide-react-native/icons/eye";
import EyeOff from "lucide-react-native/icons/eye-off";
import { StatusBar } from "expo-status-bar";
import { useEffect, useState, type ReactNode } from "react";
import { BackHandler, KeyboardAvoidingView, Pressable, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { Me } from "@web/api";
import { parseNumber, toEnglishDigits } from "@web/money";
import { shopTypes } from "@web/shop-types";
import type { StringKey } from "@web/strings";
import { api, rememberShop, setToken, wasSignedOut } from "../api";
import { useI18n } from "../i18n";
import type { Props } from "../nav";
import { useSave } from "../session";
import { rememberMe } from "../store";
import { useTheme } from "../theme";
import { Button, Choice, ErrorNote, Field, IconButton, Note, NumberField, Page, Txt, useFieldError, useToast } from "../ui";
import { Logo } from "../logo";

export function PasswordField({ label, ...rest }: { label?: string; value: string; onChange: (value: string) => void; hint?: string; error?: string; fresh?: boolean; testID?: string }) {
  const { t } = useI18n();
  const { c } = useTheme();
  const [shown, setShown] = useState(false);
  const Icon = shown ? EyeOff : Eye;
  return (
    <Field label={label ?? t("auth.password")} secureTextEntry={!shown} autoCapitalize="none" autoCorrect={false} autoComplete={rest.fresh ? "new-password" : "current-password"} {...rest}
      style={{ paddingRight: 54 }} end={<IconButton label={t(shown ? "common.hide" : "common.show")} onPress={() => setShown(!shown)} style={{ position: "absolute", right: 5, top: 5 }}><Icon size={22} color={c.ink3} /></IconButton>} />
  );
}

/** The pages before the shop opens: the brand on top, the task on a sheet over it. */
function Front({ title, lead, children }: { title: string; lead?: string; children: ReactNode }) {
  const insets = useSafeAreaInsets();
  const { c } = useTheme();
  const { language, setLanguage, o } = useI18n();
  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: c.page }}>
      <StatusBar style="dark" />
      <ScrollView keyboardShouldPersistTaps="handled" bounces={false} overScrollMode="never" contentContainerStyle={{ flexGrow: 1 }}>
        <View style={{ backgroundColor: "#f0600e", paddingTop: insets.top + 14, paddingHorizontal: 22, paddingBottom: 62, overflow: "hidden" }}>
          <View style={{ position: "absolute", right: -46, bottom: -58, opacity: 0.14, transform: [{ rotate: "-10deg" }] }}><Logo size={230} inverse /></View>
          <Pressable accessibilityRole="button" hitSlop={8} onPress={() => setLanguage(language === "bn" ? "en" : "bn")} style={{ alignSelf: "flex-end", backgroundColor: "#ffffff33", borderRadius: 20, paddingHorizontal: 16, paddingVertical: 7 }}>
            <Txt w="semibold" tone="onBrand">{language === "bn" ? "English" : "বাংলা"}</Txt>
          </Pressable>
          <View style={{ marginTop: 26, gap: 12 }}>
            <Logo size={52} inverse />
            <View>
              <Txt w="bold" tone="onBrand" style={{ fontSize: 34, lineHeight: 44 }}>DokanOS</Txt>
              <Txt size="large" w="medium" tone="onBrand">{o("front.line")}</Txt>
            </View>
          </View>
        </View>
        <View style={{ flexGrow: 1, marginTop: -30, borderTopLeftRadius: 30, borderTopRightRadius: 30, backgroundColor: c.page, paddingHorizontal: 22, paddingTop: 28, paddingBottom: insets.bottom + 24, gap: 18 }}>
          <View style={{ gap: 2 }}><Txt accessibilityRole="header" size="figure" w="bold">{title}</Txt>{lead && <Txt tone="ink2">{lead}</Txt>}</View>
          {children}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const device = () => (modelName ?? "Android").slice(0, 80);
type SignedIn = { data: Me; token: string };
/** Another person's lists go before the first screen of the new one. */
function useWelcome() {
  const client = useQueryClient();
  return async ({ data, token }: SignedIn) => {
    await rememberMe(data).catch(() => {});
    client.clear();
    client.setQueryData(["me"], data);
    // Last, because this opens the shop.
    setToken(token);
  };
}

export function AuthFlow() {
  const [step, setStep] = useState<"login" | "register" | "reset">("login");
  useEffect(() => {
    if (step === "login") return;
    const back = BackHandler.addEventListener("hardwareBackPress", () => { setStep("login"); return true; });
    return () => back.remove();
  }, [step]);
  return step === "login" ? <Login onSignup={() => setStep("register")} onReset={() => setStep("reset")} /> : <Verify key={step} purpose={step} onLogin={() => setStep("login")} />;
}

function Login({ onSignup, onReset }: { onSignup: () => void; onReset: () => void }) {
  const { t, o } = useI18n();
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [tried, setTried] = useState(false);
  const missing = (value: string) => (tried && !value.trim() ? t("error.required") : undefined);
  const welcome = useWelcome();
  const login = useSave(() => api<SignedIn>("POST", "auth/login", { phone, password, device: device() }), { onSuccess: welcome });
  return (
    <Front title={t("auth.login.title")}>
      {wasSignedOut() && login.isIdle && <Note>{o("front.ended")}</Note>}
      <Field testID="phone" label={t("common.phone")} keyboardType="phone-pad" autoComplete="tel" value={phone} onChange={setPhone} error={missing(phone)} />
      <PasswordField testID="password" value={password} onChange={setPassword} error={missing(password)} />
      <ErrorNote error={login.error} />
      <Button large look="primary" testID="login" label={t("auth.login")} busy={login.isPending} onPress={() => { setTried(true); if (phone.trim() && password) login.mutate(); }} />
      <View style={{ gap: 6 }}>
        <Button large label={t("auth.signup")} onPress={onSignup} />
        <Button look="quiet" label={t("auth.forgot")} onPress={onReset} />
      </View>
    </Front>
  );
}

/** Sign-up and password reset: prove the phone number, then set a password. */
function Verify({ purpose, onLogin }: { purpose: "register" | "reset"; onLogin: () => void }) {
  const { t, count } = useI18n();
  const register = purpose === "register";
  const [step, setStep] = useState<"phone" | "code">("phone");
  const [form, setForm] = useState({ phone: "", name: "", code: "", password: "" });
  const [testCode, setTestCode] = useState<string | null>(null);
  // The server sends one code a minute to a number.
  const [wait, setWait] = useState(0);
  useEffect(() => {
    if (wait === 0) return;
    const timer = setTimeout(() => setWait(wait - 1), 1000);
    return () => clearTimeout(timer);
  }, [wait]);
  const set = (field: keyof typeof form) => (value: string) => setForm((f) => ({ ...f, [field]: value }));
  const welcome = useWelcome();
  const send = useSave(() => api<{ data: { test_code: string | null } }>("POST", "auth/otp", { phone: form.phone, purpose }), {
    onSuccess: ({ data }) => { setTestCode(data.test_code); setStep("code"); setWait(60); },
  });
  const finish = useSave(() => api<SignedIn>("POST", register ? "auth/register" : "auth/password", {
    phone: form.phone, code: toEnglishDigits(form.code), password: form.password, device: device(), ...(register && { name: form.name.trim() }),
  }), { onSuccess: welcome });
  const sendError = useFieldError(send.error);
  const finishError = useFieldError(finish.error);
  return (
    <Front title={t(register ? "auth.signup.title" : "auth.reset.title")}>
      {step === "phone" ? (
        <>
          <Field label={t("common.phone")} hint={t("auth.phone.hint")} keyboardType="phone-pad" autoComplete="tel" value={form.phone} onChange={set("phone")} error={sendError("phone")} />
          <ErrorNote error={send.error} />
          <Button large look="primary" label={t("auth.send_code")} busy={send.isPending} disabled={!form.phone.trim()} onPress={() => send.mutate()} />
        </>
      ) : (
        <>
          {testCode ? <Note>{t("auth.code.test", { code: testCode })}</Note> : <Txt>{t("auth.code.sent", { phone: form.phone })}</Txt>}
          <Field big label={t("auth.code")} keyboardType="number-pad" autoComplete="sms-otp" maxLength={6} value={form.code} onChange={set("code")} error={finishError("code")} />
          {register && <Field label={t("auth.your_name")} autoComplete="name" maxLength={120} value={form.name} onChange={set("name")} error={finishError("name")} />}
          <PasswordField fresh hint={t("auth.password.hint")} value={form.password} onChange={set("password")} error={finishError("password") && t("auth.password.hint")} />
          <ErrorNote error={finish.error ?? send.error} />
          <Button large look="primary" label={t(register ? "auth.finish" : "common.save")} busy={finish.isPending} disabled={form.code.length < 6 || form.password.length < 8 || (register && !form.name.trim())} onPress={() => finish.mutate()} />
          <Button label={wait > 0 ? t("auth.resend_in", { seconds: count(wait) }) : t("auth.resend")} busy={send.isPending} disabled={wait > 0} onPress={() => send.mutate()} />
          <Button look="quiet" label={t("auth.change_phone")} onPress={() => { setStep("phone"); setTestCode(null); finish.reset(); send.reset(); }} />
        </>
      )}
      <Button look="quiet" label={`${t("auth.have")} ${t("auth.login")}`} onPress={onLogin} />
    </Front>
  );
}

/** A person without a shop opens the first one. */
export function SetupScreen({ me }: { me: Me }) {
  const { t } = useI18n();
  const client = useQueryClient();
  const [form, setForm] = useState({ name: "", address: "", opening_cash: "" });
  const [type, setType] = useState<(typeof shopTypes)[number]>("grocery");
  const set = (field: keyof typeof form) => (value: string) => setForm((f) => ({ ...f, [field]: value }));
  const cash = form.opening_cash === "" ? null : parseNumber(form.opening_cash);
  const create = useSave(() => api<{ data: { id: string } }>("POST", "shops", { name: form.name.trim(), business_type: type, phone: me.phone, address: form.address.trim() || null, opening_cash: cash }), {
    onSuccess: async ({ data }) => { rememberShop(data.id); await client.refetchQueries({ queryKey: ["me"] }); },
  });
  const error = useFieldError(create.error);
  return (
    <Front title={t("setup.title")} lead={t("setup.lead")}>
      <Field label={t("setup.shop_name")} value={form.name} onChange={set("name")} maxLength={120} error={error("name")} />
      <Choice label={t("setup.type")} value={type} onChange={setType} options={shopTypes.map((value) => ({ value, label: t(`type.${value}` as StringKey) }))} />
      <Field optional label={t("common.address")} value={form.address} onChange={set("address")} maxLength={255} />
      <NumberField optional label={t("setup.cash")} hint={t("setup.cash.hint")} value={form.opening_cash} onChange={set("opening_cash")} error={error("opening_cash")} />
      <ErrorNote error={create.error} />
      <Button large look="primary" label={t("setup.create")} busy={create.isPending} disabled={!form.name.trim() || (form.opening_cash !== "" && cash === null)} onPress={() => create.mutate()} />
    </Front>
  );
}

/** A shop asks to add someone who already has an account. Nothing happens until they answer. */
export function InvitationScreen({ me }: { me: Me }) {
  const { t } = useI18n();
  const client = useQueryClient();
  const invitation = me.invitations[0];
  const answer = useSave((accept: boolean) => api<{ data: Me }>("POST", "auth/invitations", { shop_id: invitation.shop_id, accept }), {
    onSuccess: ({ data }, accept) => { if (accept) rememberShop(invitation.shop_id); client.setQueryData(["me"], data); },
  });
  return (
    <Front title={t("invite.title", { shop: invitation.name })} lead={t("invite.body", { role: t(`role.${invitation.role}` as StringKey) })}>
      <ErrorNote error={answer.error} />
      <Button large look="primary" label={t("invite.accept")} busy={answer.isPending} onPress={() => answer.mutate(true)} />
      <Button label={t("invite.decline")} disabled={answer.isPending} onPress={() => answer.mutate(false)} />
    </Front>
  );
}

function PasswordForm({ first, onDone }: { first?: boolean; onDone?: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const client = useQueryClient();
  const [current, setCurrent] = useState("");
  const [password, setPassword] = useState("");
  const save = useSave(() => api<{ data: Me }>("POST", "auth/change-password", { current, password }), {
    onSuccess: ({ data }) => { client.setQueryData(["me"], data); toast(t("password.changed")); onDone?.(); },
  });
  return (
    <>
      <PasswordField label={t(first ? "team.password" : "password.current")} value={current} onChange={setCurrent} />
      <PasswordField fresh label={t("password.new")} hint={t("auth.password.hint")} value={password} onChange={setPassword} />
      <ErrorNote error={save.error} />
      <Button large look="primary" label={t("password.change")} busy={save.isPending} disabled={!current || password.length < 8} onPress={() => save.mutate()} />
    </>
  );
}
export function FirstPasswordScreen() {
  const { t } = useI18n();
  return <Front title={t("password.first")} lead={t("password.first.lead")}><PasswordForm first /></Front>;
}
export function PasswordScreen({ navigation }: Props<"Password">) {
  return <Page padded><PasswordForm onDone={() => navigation.goBack()} /></Page>;
}
