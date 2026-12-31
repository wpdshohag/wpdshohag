import { useQueryClient } from "@tanstack/react-query";
import ChevronRight from "lucide-react-native/icons/chevron-right";
import CircleUser from "lucide-react-native/icons/circle-user";
import CloudUpload from "lucide-react-native/icons/cloud-upload";
import FileLock from "lucide-react-native/icons/file-lock";
import Globe from "lucide-react-native/icons/globe";
import KeyRound from "lucide-react-native/icons/key-round";
import LogOut from "lucide-react-native/icons/log-out";
import ReceiptText from "lucide-react-native/icons/receipt-text";
import Trash from "lucide-react-native/icons/trash-2";
import type { LucideIcon } from "lucide-react-native";
import { useState } from "react";
import { Linking, Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { StringKey } from "@web/strings";
import { api, build, isUnreachable, play, server, setToken, version } from "../api";
import { useI18n } from "../i18n";
import { useGoogleClient } from "../google";
import { useGo } from "../nav";
import { useAppInfo, useQueue, useSave, useSession } from "../session";
import { Sheet } from "../sheet";
import { ShopFace } from "../shop-logo";
import { forgetPhone } from "../store";
import { useTheme } from "../theme";
import { Button, Choice, ErrorNote, Group, IconTile, Note, Page, Row, Tag, Txt, useToast } from "../ui";

/** Without a store, the app itself has to say that there is a newer one. Google Play does that for its own copy. */
export function useNewer() {
  const app = useAppInfo().data;
  return !play && app && app.version > build && app.url.startsWith("https://") ? app : null;
}

export function MoreScreen() {
  const { t, o, language, setLanguage, count } = useI18n();
  const { c, choice, choose } = useTheme();
  const { me, shop, branch, branches, switchShop, switchBranch, can } = useSession();
  const go = useGo();
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const newer = useNewer();
  const google = useGoogleClient();
  const open = (url: string) => void Linking.openURL(url).catch(() => toast(o("open.failed")));
  const [leaving, setLeaving] = useState(false);
  const waiting = useQueue().filter((sale) => sale.userId === me.id && sale.state !== "synced").length;
  const item = (label: string, Icon: LucideIcon, onPress: () => void, { note, last, chevron = true }: { note?: string; last?: boolean; chevron?: boolean } = {}) => (
    <Row key={label} last={last} onPress={onPress}><IconTile size={40}><Icon size={20} color={c.ink2} /></IconTile><Txt size="large" w="medium" style={{ flex: 1 }}>{label}</Txt>{note && <Tag tone="amber">{note}</Tag>}{chevron && <ChevronRight size={20} color={c.ink3} />}</Row>
  );
  return (
    <Page>
      <Pressable testID="profile" accessibilityRole="button" android_ripple={{ color: c.ripple }} onPress={() => go.navigate("Profile")} style={{ flexDirection: "row", alignItems: "center", gap: 14, paddingTop: insets.top + 18, paddingHorizontal: 16, paddingBottom: 20 }}>
        <ShopFace size={60} />
        <View style={{ flex: 1 }}>
          <Txt accessibilityRole="header" size="title" w="bold" numberOfLines={2}>{shop.name}</Txt>
          <Txt tone="ink2">{me.name}, {t(`role.${shop.role}` as StringKey)}</Txt>
          <Txt w="medium" tone="brandInk">{t(can("manage_shop") ? "profile.open" : "profile.own_name")}</Txt>
        </View>
        <ChevronRight size={20} color={c.ink3} />
      </Pressable>
      {newer && <View style={{ marginHorizontal: 16, marginBottom: 16, padding: 18, gap: 12, borderRadius: 26, backgroundColor: c.hero }}><Txt size="large" w="semibold" style={{ color: c.onHero }}>{o("update.ready")}</Txt><Button large look="primary" label={o("update.get")} onPress={() => open(newer.url)} /></View>}
      <Group>
        {can("sell") && item(t("nav.sales"), ReceiptText, () => go.navigate("Sales"))}
        {can("sell") && item(t("offline.title"), CloudUpload, () => go.navigate("Waiting"), { note: waiting ? count(waiting) : undefined })}
        {item(t(me.has_password === false ? "password.set" : "password.change"), KeyRound, () => go.navigate("Password"))}
        {(google || me.google) && item(t("google.title"), CircleUser, () => go.navigate("Google"))}
        {!play && item(o("more.web.open"), Globe, () => open(server))}
        {item(o("more.privacy"), FileLock, () => open(`${server}/privacy`), { last: true })}
      </Group>
      <Txt size="small" tone="ink2" style={{ paddingHorizontal: 20, paddingTop: 10 }}>{play ? o("more.web.play").replace("{site}", server.replace("https://", "")) : o("more.web")}</Txt>
      <View style={{ paddingHorizontal: 16, paddingVertical: 24, gap: 20 }}>
        {me.shops.length > 1 && <Choice label={o("more.shop")} value={shop.id} onChange={switchShop} options={me.shops.map((s) => ({ value: s.id, label: s.name }))} />}
        {branch && <Choice label={t("branch.open")} value={branch.id} onChange={switchBranch} options={branches.map((b) => ({ value: b.id, label: b.name }))} />}
        <Choice label={t("settings.language")} value={language} onChange={setLanguage} options={[{ value: "bn", label: "বাংলা" }, { value: "en", label: "English" }]} />
        <Choice label={t("settings.theme")} value={choice} onChange={choose} options={[{ value: "light", label: t("settings.light") }, { value: "dark", label: t("settings.dark") }, { value: "phone", label: o("theme.phone") }]} />
      </View>
      <Group>
        {item(t("auth.logout"), LogOut, () => setLeaving(true), { chevron: false })}
        {item(t("delete.title"), Trash, () => go.navigate("DeleteAccount"), { last: true })}
      </Group>
      <Txt size="small" tone="ink3" style={{ textAlign: "center", paddingTop: 18 }}>{o("more.version")} {version}</Txt>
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
