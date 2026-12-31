import ImagePlus from "lucide-react-native/icons/image-plus";
import { useState } from "react";
import { Alert, Pressable, View } from "react-native";
import type { Me, ShopDetails } from "@web/api";
import { shopTypes } from "@web/shop-types";
import type { StringKey } from "@web/strings";
import { api } from "../api";
import { useI18n } from "../i18n";
import type { Props } from "../nav";
import { useSave, useSession, useShopDetails } from "../session";
import { pickLogo, ShopFace } from "../shop-logo";
import { useTheme } from "../theme";
import { Button, Choice, ErrorNote, Field, Loading, LoadError, Page, Txt, useFieldError, useToast } from "../ui";

/** The shop as its customers see it, and the person's own name. Only the owner changes the shop. */
export function ProfileScreen({ navigation }: Props<"Profile">) {
  const { me, shop, can } = useSession();
  const owner = can("manage_shop");
  const details = useShopDetails();
  const done = () => navigation.goBack();
  if (!owner) return <ProfileForm me={me} onDone={done} />;
  if (!details.data) return details.error ? <LoadError error={details.error} retry={() => details.refetch()} /> : <Loading />;
  return <ProfileForm key={shop.id} me={me} details={details.data} onDone={done} />;
}

function ProfileForm({ me, details, onDone }: { me: Me; details?: ShopDetails; onDone: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const [form, setForm] = useState({ name: details?.name ?? "", phone: details?.phone ?? "", address: details?.address ?? "" });
  const [type, setType] = useState(details?.business_type ?? "other");
  const [own, setOwn] = useState(me.name);
  const set = (field: keyof typeof form) => (value: string) => setForm((f) => ({ ...f, [field]: value }));
  const saveShop = useSave(() => api("PATCH", "shop", { name: form.name.trim(), business_type: type, phone: form.phone.trim() || null, address: form.address.trim() || null }));
  const saveOwn = useSave(() => api("PATCH", "auth/me", { name: own.trim() }));
  const save = async () => {
    try {
      if (details) await saveShop.mutateAsync();
      if (own.trim() !== me.name) await saveOwn.mutateAsync();
      toast(t("common.saved"));
      onDone();
    } catch { /* The page shows it. */ }
  };
  const error = useFieldError(saveShop.error);
  const ownError = useFieldError(saveOwn.error);
  return (
    <Page padded footer={<><ErrorNote error={saveShop.error ?? saveOwn.error} /><Button large look="primary" testID="save-profile" label={t("common.save")} busy={saveShop.isPending || saveOwn.isPending} disabled={!own.trim() || (!!details && !form.name.trim())} onPress={() => void save()} /></>}>
      {details && (
        <>
          <LogoField />
          <Field testID="shop-name" label={t("setup.shop_name")} value={form.name} onChange={set("name")} maxLength={120} error={error("name")} />
          <Choice label={t("setup.type")} value={type} onChange={setType} options={shopTypes.map((value) => ({ value: value as string, label: t(`type.${value}` as StringKey) }))} />
          <Field optional label={t("common.phone")} keyboardType="phone-pad" value={form.phone} onChange={set("phone")} error={error("phone")} />
          <Field optional label={t("common.address")} value={form.address} onChange={set("address")} maxLength={255} />
        </>
      )}
      <Field testID="own-name" label={t("profile.own_label")} hint={t("profile.own_name.hint")} autoComplete="name" value={own} onChange={setOwn} maxLength={120} error={ownError("name")} />
    </Page>
  );
}

function LogoField() {
  const { t } = useI18n();
  const { c } = useTheme();
  const { shop } = useSession();
  const toast = useToast();
  const put = useSave(async () => {
    const image = await pickLogo();
    if (image) await api("PUT", "shop/logo", { image });
    return image !== null;
  }, { onSuccess: (changed) => { if (changed) toast(t("common.saved")); } });
  const remove = useSave(() => api("DELETE", "shop/logo"), { onSuccess: () => toast(t("logo.removed")) });
  const busy = put.isPending || remove.isPending;
  const label = t(shop.logo ? "logo.change" : "logo.add");
  const ask = () => Alert.alert(t("logo.remove"), t("logo.remove.body"), [
    { text: t("common.cancel"), style: "cancel" },
    { text: t("logo.remove"), style: "destructive", onPress: () => remove.mutate() },
  ], { cancelable: true });
  return (
    <View style={{ gap: 14 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 16 }}>
        <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={busy} onPress={() => put.mutate()}>
          {shop.logo ? <ShopFace size={96} /> : <View style={{ width: 96, height: 96, borderRadius: 27, borderWidth: 2, borderStyle: "dashed", borderColor: c.ink3, alignItems: "center", justifyContent: "center" }}><ImagePlus size={30} color={c.ink2} /></View>}
        </Pressable>
        <View style={{ flex: 1 }}><Txt size="large" w="semibold">{t("logo.title")}</Txt><Txt tone="ink2">{t("logo.hint")}</Txt></View>
      </View>
      <View style={{ flexDirection: "row", gap: 10 }}>
        <Button testID="logo-pick" label={label} busy={put.isPending} disabled={busy} onPress={() => put.mutate()} style={{ flex: 1, ...(!shop.logo && { maxWidth: 220 }) }} />
        {shop.logo && <Button label={t("logo.remove")} busy={remove.isPending} disabled={busy} onPress={ask} style={{ flex: 1 }} />}
      </View>
      <ErrorNote error={put.error ?? remove.error} />
    </View>
  );
}
