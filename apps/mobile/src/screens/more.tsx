import { useQuery, useQueryClient } from "@tanstack/react-query";
import ChevronRight from "lucide-react-native/icons/chevron-right";
import { useState } from "react";
import { Linking, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { StringKey } from "@web/strings";
import { api, build, isUnreachable, server, setToken } from "../api";
import { useI18n } from "../i18n";
import { useGo } from "../nav";
import { useQueue, useSave, useSession } from "../session";
import { Sheet } from "../sheet";
import { forgetPhone } from "../store";
import { useTheme } from "../theme";
import { Button, Choice, ErrorNote, Heading, Note, Page, Row, ruled, Txt, useToast } from "../ui";

/** Without a store, the app itself has to say that there is a newer one. */
export const useNewer = () => useQuery({
  queryKey: ["app"], staleTime: 6 * 3600_000, retry: false,
  queryFn: () => api<{ data: { version: number; url: string } }>("GET", "app").then(({ data }) => (data.version > build && data.url.startsWith("https://") ? data : null)),
}).data;

export function MoreScreen() {
  const { t, o, language, setLanguage, count } = useI18n();
  const { c, choice, choose } = useTheme();
  const { me, shop, branch, branches, switchShop, switchBranch, can } = useSession();
  const go = useGo();
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const newer = useNewer();
  const open = (url: string) => void Linking.openURL(url).catch(() => toast(o("open.failed")));
  const [leaving, setLeaving] = useState(false);
  const waiting = useQueue().filter((sale) => sale.userId === me.id && sale.state !== "synced").length;
  const item = (label: string, onPress: () => void, note?: string) => (
    <Row key={label} onPress={onPress}><Txt size="large" w="medium" style={{ flex: 1 }}>{label}</Txt>{note && <Txt tone="amber" w="medium">{note}</Txt>}<ChevronRight size={20} color={c.ink3} /></Row>
  );
  return (
    <Page>
      <View style={{ paddingTop: insets.top + 16, paddingHorizontal: 16, paddingBottom: 14 }}>
        <Txt accessibilityRole="header" size="figure" w="bold" numberOfLines={2}>{shop.name}</Txt>
        <Txt tone="ink2">{me.name}, {t(`role.${shop.role}` as StringKey)}</Txt>
      </View>
      {newer && <View style={{ padding: 16, gap: 10 }}><Note tone="green">{o("update.ready")}</Note><Button look="primary" label={o("update.get")} onPress={() => open(newer.url)} /></View>}
      <View style={ruled(c)}>
        {can("sell") && item(t("nav.sales"), () => go.navigate("Sales"))}
        {can("sell") && item(t("offline.title"), () => go.navigate("Waiting"), waiting ? count(waiting) : undefined)}
        {item(t("password.change"), () => go.navigate("Password"))}
      </View>
      <View style={{ padding: 16, gap: 18 }}>
        {me.shops.length > 1 && <Choice label={o("more.shop")} value={shop.id} onChange={switchShop} options={me.shops.map((s) => ({ value: s.id, label: s.name }))} />}
        {branch && <Choice label={t("branch.open")} value={branch.id} onChange={switchBranch} options={branches.map((b) => ({ value: b.id, label: b.name }))} />}
        <Choice label={t("settings.language")} value={language} onChange={setLanguage} options={[{ value: "bn", label: "বাংলা" }, { value: "en", label: "English" }]} />
        <Choice label={t("settings.theme")} value={choice} onChange={choose} options={[{ value: "light", label: t("settings.light") }, { value: "dark", label: t("settings.dark") }, { value: "phone", label: o("theme.phone") }]} />
      </View>
      <Heading>{t("nav.more")}</Heading>
      <View style={{ paddingHorizontal: 16, gap: 12, alignItems: "flex-start" }}>
        <Txt tone="ink2">{o("more.web")}</Txt>
        <Button label={o("more.web.open")} onPress={() => open(server)} />
        <Button look="quiet" label={t("auth.logout")} onPress={() => setLeaving(true)} style={{ marginLeft: -16, marginTop: 8 }} />
        <Txt size="small" tone="ink3">{o("more.version")} 1.0.0 ({build})</Txt>
      </View>
      {leaving && <Logout waiting={waiting} onClose={() => setLeaving(false)} />}
    </Page>
  );
}

/** Someone with unsent sales stays signed in, because only their account can send them. */
function Logout({ waiting, onClose }: { waiting: number; onClose: () => void }) {
  const { t, o } = useI18n();
  const client = useQueryClient();
  const leave = useSave(async () => {
    // A phone without internet can still be handed over. The token then ends when the password changes.
    await api("POST", "auth/logout", undefined, { timeout: 8_000 }).catch((error) => { if (!isUnreachable(error)) throw error; });
    await forgetPhone();
  }, { onSuccess: () => { setToken(null); client.clear(); } });
  return (
    <Sheet title={t("auth.logout")} onClose={onClose}>
      {waiting > 0 ? <Note>{t("offline.logout", { count: waiting })}</Note> : (
        <>
          <Txt size="large">{o("logout.ask")}</Txt>
          <ErrorNote error={leave.error} />
          <Button large look="danger" label={t("auth.logout")} busy={leave.isPending} onPress={() => leave.mutate()} />
        </>
      )}
    </Sheet>
  );
}
