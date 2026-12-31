import { useQueryClient } from "@tanstack/react-query";
import { modelName } from "expo-device";
import Eye from "lucide-react-native/icons/eye";
import EyeOff from "lucide-react-native/icons/eye-off";
import { StatusBar } from "expo-status-bar";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Alert, BackHandler, Image, KeyboardAvoidingView, Linking, Pressable, ScrollView, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { Me } from "@web/api";
import { parseNumber, toEnglishDigits } from "@web/money";
import { shopTypes } from "@web/shop-types";
import type { StringKey } from "@web/strings";
import { api, rememberShop, server, setToken, wasSignedOut } from "../api";
import { GoogleButton, type GoogleAnswer, type NewGoogle } from "../google";
import { useI18n } from "../i18n";
import type { Props } from "../nav";
import { useQueue, useSave, useSession } from "../session";
import { forgetPhone, rememberMe } from "../store";
import { radius, useTheme } from "../theme";
import { Button, Choice, ErrorNote, Field, IconButton, Note, NumberField, Page, Txt, useFieldError, useToast } from "../ui";
import evening from "../../assets/evening.webp";
import { Behind, ClockShade, EdgesProvider, Glass, type Target } from "../glass";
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

/** The pages before the shop opens: the name on a glass bar, then the task. The first of them shows a shop in the evening behind the bar. */
function Front({ title, lead, picture, children }: { title: string; lead?: string; picture?: boolean; children: ReactNode }) {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const { c, isDark } = useTheme();
  const { language, setLanguage } = useI18n();
  const target: Target = useRef(null);
  // On a phone held sideways or a small one the fields matter more than the picture.
  const tall = picture && height > 620 ? Math.min(insets.top + height * 0.33, 420) : 0;
  const night = tall > 0;
  return (
    <View style={{ flex: 1 }}>
      <StatusBar style={night || isDark ? "light" : "dark"} />
      <Behind target={target}>
        <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
          <ScrollView keyboardShouldPersistTaps="handled" bounces={false} overScrollMode="never" contentContainerStyle={{ flexGrow: 1, paddingTop: night ? 0 : insets.top + 90 }}>
            {night && <Image importantForAccessibility="no-hide-descendants" source={evening} resizeMode="cover" fadeDuration={0} style={{ width, height: tall }} />}
            <View style={[{ width: "100%", maxWidth: 520, alignSelf: "center", paddingHorizontal: 20, paddingBottom: insets.bottom + 24, gap: 16 }, night && { flexGrow: 1, maxWidth: undefined, marginTop: -radius.lg, paddingTop: 22, backgroundColor: c.page, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg }]}>
              <View style={{ gap: 2 }}><Txt accessibilityRole="header" size="figure" w="bold">{title}</Txt>{lead && <Txt tone="ink2">{lead}</Txt>}</View>
              <EdgesProvider value={{ top: 0, bottom: 0 }}>{children}</EdgesProvider>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </Behind>
      {!night && <ClockShade height={insets.top + 10} />}
      <Glass target={target} night={night} style={{ position: "absolute", top: insets.top + 8, left: 12, right: 12, height: 56, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingLeft: 16, paddingRight: 6 }}>
        <Logo night={night} />
        <Pressable accessibilityRole="button" hitSlop={6} android_ripple={{ color: "#ffffff22", borderless: true, radius: 40 }} onPress={() => setLanguage(language === "bn" ? "en" : "bn")} style={{ minHeight: 44, justifyContent: "center", paddingHorizontal: 12 }}>
          <Txt w="semibold" style={night && { color: "#eceef0" }}>{language === "bn" ? "English" : "বাংলা"}</Txt>
        </Pressable>
      </Glass>
    </View>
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
  const [step, setStep] = useState<"login" | "register" | "reset" | NewGoogle>("login");
  useEffect(() => {
    if (step === "login") return;
    const back = BackHandler.addEventListener("hardwareBackPress", () => { setStep("login"); return true; });
    return () => back.remove();
  }, [step]);
  const back = () => setStep("login");
  if (typeof step === "object") return <Verify key="google" purpose="google" google={step} onLogin={back} />;
  return step === "login" ? <Login onGoogle={setStep} onSignup={() => setStep("register")} onReset={() => setStep("reset")} /> : <Verify key={step} purpose={step} onLogin={back} onGoogle={setStep} />;
}

const withGoogle = (answer: GoogleAnswer) => api<SignedIn>("POST", "auth/google", { ...answer, device: device() });

function Login({ onSignup, onReset, onGoogle }: { onGoogle: (person: NewGoogle) => void; onSignup: () => void; onReset: () => void }) {
  const { t, o } = useI18n();
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [tried, setTried] = useState(false);
  const missing = (value: string) => (tried && !value.trim() ? t("error.required") : undefined);
  const welcome = useWelcome();
  const login = useSave(() => api<SignedIn>("POST", "auth/login", { phone, password, device: device() }), { onSuccess: welcome });
  return (
    <Front picture title={t("auth.login.title")}>
      {wasSignedOut() && login.isIdle && <Note>{o("front.ended")}</Note>}
      <Field testID="phone" label={t("common.phone")} keyboardType="phone-pad" autoComplete="tel" value={phone} onChange={setPhone} error={missing(phone)} />
      <PasswordField testID="password" value={password} onChange={setPassword} error={missing(password)} />
      <ErrorNote error={login.error} />
      <Button large look="primary" testID="login" label={t("auth.login")} busy={login.isPending} onPress={() => { setTried(true); if (phone.trim() && password) login.mutate(); }} />
      <GoogleButton divided send={withGoogle} onDone={welcome} onNew={onGoogle} />
      <View style={{ gap: 6 }}>
        <Button large label={t("auth.signup")} onPress={onSignup} />
        <Button look="quiet" label={t("auth.forgot")} onPress={onReset} />
      </View>
    </Front>
  );
}

/** Sign-up and password reset: prove the phone number, then set a password. Someone new from Google proves the number and needs no password. */
function Verify({ purpose, google, onLogin, onGoogle }: { purpose: "register" | "reset" | "google"; google?: NewGoogle; onLogin: () => void; onGoogle?: (person: NewGoogle) => void }) {
  const { t, o, count } = useI18n();
  const toast = useToast();
  const register = purpose === "register";
  const [step, setStep] = useState<"phone" | "code">("phone");
  const [form, setForm] = useState({ phone: "", name: google?.name ?? "", code: "", password: "" });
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
  const finish = useSave(() => api<SignedIn>("POST", google ? "auth/google" : register ? "auth/register" : "auth/password", {
    phone: form.phone, code: toEnglishDigits(form.code), device: device(), ...(google ? { credential: google.credential, nonce: google.nonce } : { password: form.password }), ...(purpose !== "reset" && { name: form.name.trim() }),
  }), { onSuccess: welcome });
  const sendError = useFieldError(send.error);
  const finishError = useFieldError(finish.error);
  return (
    <Front title={t(google ? "google.phone.title" : register ? "auth.signup.title" : "auth.reset.title")} lead={google && step === "phone" ? t("google.phone.lead") : undefined}>
      {step === "phone" ? (
        <>
          <Field label={t("common.phone")} hint={t("auth.phone.hint")} keyboardType="phone-pad" autoComplete="tel" value={form.phone} onChange={set("phone")} error={sendError("phone")} />
          <ErrorNote error={send.error} />
          <Button large look="primary" label={t("auth.send_code")} busy={send.isPending} disabled={!form.phone.trim()} onPress={() => send.mutate()} />
          {purpose !== "reset" && <Txt size="small" tone="ink2" style={{ textAlign: "center" }}>{t("privacy.accept")} <Txt size="small" w="semibold" tone="brandInk" accessibilityRole="link" onPress={() => void Linking.openURL(`${server}/privacy`).catch(() => toast(o("open.failed")))}>{t("privacy.read")}</Txt></Txt>}
          {register && <GoogleButton divided send={withGoogle} onDone={welcome} onNew={onGoogle} />}
        </>
      ) : (
        <>
          {testCode ? <Note>{t("auth.code.test", { code: testCode })}</Note> : <Txt>{t("auth.code.sent", { phone: form.phone })}</Txt>}
          <Field big label={t("auth.code")} keyboardType="number-pad" autoComplete="sms-otp" maxLength={6} value={form.code} onChange={set("code")} error={finishError("code")} />
          {purpose !== "reset" && <Field label={t("auth.your_name")} autoComplete="name" maxLength={120} value={form.name} onChange={set("name")} error={finishError("name")} />}
          {!google && <PasswordField fresh hint={t("auth.password.hint")} value={form.password} onChange={set("password")} error={finishError("password") && t("auth.password.hint")} />}
          <ErrorNote error={finish.error ?? send.error} />
          <Button large look="primary" label={t(google ? "auth.login" : register ? "auth.finish" : "common.save")} busy={finish.isPending} disabled={form.code.length < 6 || (!google && form.password.length < 8) || (purpose !== "reset" && !form.name.trim())} onPress={() => finish.mutate()} />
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
  // Someone who came with Google has no password to type.
  const none = client.getQueryData<Me>(["me"])?.has_password === false;
  const [current, setCurrent] = useState("");
  const [password, setPassword] = useState("");
  const save = useSave(() => api<{ data: Me }>("POST", "auth/change-password", { ...(!none && { current }), password }), {
    onSuccess: ({ data }) => { client.setQueryData(["me"], data); toast(t("password.changed")); onDone?.(); },
  });
  return (
    <>
      {none ? <Txt size="large">{t("password.set.lead")}</Txt> : <PasswordField label={t(first ? "team.password" : "password.current")} value={current} onChange={setCurrent} />}
      <PasswordField fresh label={t("password.new")} hint={t("auth.password.hint")} value={password} onChange={setPassword} />
      <ErrorNote error={save.error} />
      <Button large look="primary" label={t(none ? "password.set" : "password.change")} busy={save.isPending} disabled={(!none && !current) || password.length < 8} onPress={() => save.mutate()} />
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

/** Connect a Google account, or take it off again. */
export function GoogleScreen({ navigation }: Props<"Google">) {
  const { t } = useI18n();
  const { me } = useSession();
  const client = useQueryClient();
  const toast = useToast();
  const [password, setPassword] = useState("");
  const done = ({ data }: { data: Me }) => { client.setQueryData(["me"], data); toast(t("common.saved")); navigation.goBack(); };
  const unlink = useSave(() => api<{ data: Me }>("DELETE", "auth/google"), { onSuccess: done });
  return (
    <Page padded>
      <Txt size="title" w="semibold">{me.google ?? t("google.none")}</Txt>
      {me.has_password === false ? <><Txt size="large">{t("google.password_first")}</Txt><Button large look="primary" label={t("password.set")} onPress={() => navigation.replace("Password")} /></>
        : me.google ? <><Txt size="large">{t("google.unlink.lead", { email: me.google })}</Txt><ErrorNote error={unlink.error} /><Button large label={t("google.unlink")} busy={unlink.isPending} onPress={() => unlink.mutate()} /></>
        : <><Txt size="large">{t("google.link.lead")}</Txt><PasswordField value={password} onChange={setPassword} />{password !== "" && <GoogleButton send={(answer) => api<{ data: Me }>("PUT", "auth/google", { ...answer, password })} onDone={done} />}</>}
    </Page>
  );
}

/** Google Play asks for this in every app where people sign up. The server waits two weeks, and signing in takes it back. */
export function DeleteAccountScreen({ navigation }: Props<"DeleteAccount">) {
  const { t, o } = useI18n();
  const client = useQueryClient();
  const toast = useToast();
  const { me } = useSession();
  const waiting = useQueue().filter((sale) => sale.userId === me.id && sale.state !== "synced").length;
  const [password, setPassword] = useState("");
  const remove = useSave(async () => {
    await api("POST", "auth/delete", { phone: me.phone, password });
    await forgetPhone();
  }, { onSuccess: () => { toast(t("delete.done")); setToken(null); client.clear(); } });
  // The phone may fill in a saved password, and then only this question stands between a tap and the deletion.
  const ask = () => Alert.alert(t("delete.sure"), t("delete.sure.body", { phone: me.phone }), [
    { text: t("common.cancel"), style: "cancel" },
    { text: t("delete.yes"), style: "destructive", onPress: () => remove.mutate() },
  ], { cancelable: true });
  if (waiting > 0) return <Page padded><Note>{t("offline.logout", { count: waiting })}</Note></Page>;
  return (
    <Page padded>
      <View style={{ gap: 12 }}>{(["delete.shop", "delete.staff", "delete.wait"] as const).map((key) => <Txt key={key} size="large">{t(key)}</Txt>)}</View>
      {me.has_password === false ? <><Txt size="large" w="semibold">{o("delete.no_password")}</Txt><Button large label={t("password.set")} onPress={() => navigation.navigate("Password")} /></> : (
        <>
          <PasswordField testID="delete-password" value={password} onChange={setPassword} />
          <ErrorNote error={remove.error} />
          <Button large look="danger" testID="delete-account" label={t("delete.do")} busy={remove.isPending} disabled={!password} onPress={ask} />
        </>
      )}
    </Page>
  );
}
