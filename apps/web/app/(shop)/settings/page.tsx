"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { Invitations, PasswordForm } from "@/components/account-gate";
import { useToast } from "@/components/providers";
import { Button, Choice, Dialog, ErrorNote, Loading, LoadError, NumberField, PageHead, SelectField, TextField, useFieldError } from "@/components/ui";
import { api, rememberShop } from "@/lib/api";
import { useI18n, type Language } from "@/lib/i18n";
import { parseNumber, trimQuantity } from "@/lib/money";
import { useQueue } from "@/lib/offline/hooks";
import { forgetDevice } from "@/lib/offline/store";
import { useSave, useSession } from "@/lib/session";
import { shopTypes } from "@/lib/shop-types";
import type { StringKey } from "@/lib/strings";

type ShopDetails = { name: string; business_type: string; phone: string | null; address: string | null; allow_negative_stock: boolean; cashier_discount_limit: string };

export default function SettingsPage() {
  const { t, language, setLanguage } = useI18n();
  const { me, shop, can, switchShop } = useSession();
  const router = useRouter();
  const client = useQueryClient();
  const [theme, setTheme] = useState<"light" | "dark">(() => (typeof document !== "undefined" && document.documentElement.dataset.theme === "dark" ? "dark" : "light"));
  const details = useQuery({ queryKey: ["shop"], queryFn: () => api<{ data: ShopDetails }>("GET", "shop").then((r) => r.data) });
  const unsent = useQueue().filter((sale) => sale.state !== "synced" && sale.userId === me.id).length;
  const [changing, setChanging] = useState(false);
  const logout = useSave(() => api("POST", "auth/logout"), { onSuccess: async () => { await forgetDevice().catch(() => {}); rememberShop(null); client.clear(); router.replace("/login"); } });
  const changeTheme = (next: "light" | "dark") => {
    localStorage.setItem("dokanos.theme", next);
    if (next === "dark") document.documentElement.dataset.theme = "dark"; else delete document.documentElement.dataset.theme;
    setTheme(next);
  };

  return (
    <>
      <PageHead title={t("nav.settings")} />
      <div className="divide-y divide-line border-y border-line bg-sheet">
        {can("manage_shop") && (details.error ? <LoadError error={details.error} retry={() => details.refetch()} /> : !details.data ? <Loading rows={3} /> : <ShopForm key={shop.id} details={details.data} />)}
        <Group title={t("settings.language")}><Choice<Language> hideLabel label={t("settings.language")} value={language} onChange={setLanguage} options={[{ value: "bn", label: "বাংলা" }, { value: "en", label: "English" }]} /></Group>
        <Group title={t("settings.theme")}><Choice hideLabel label={t("settings.theme")} value={theme} onChange={changeTheme} options={[{ value: "light", label: t("settings.light") }, { value: "dark", label: t("settings.dark") }]} /></Group>
        <Group title={t("settings.account")}>
          <p className="text-lg font-medium">{me.name}</p>
          <p className="num mb-4 text-ink-2">{me.phone}, {t(`role.${shop.role}` as StringKey)}</p>
          {me.shops.length > 1 && <div className="mb-4 max-w-sm"><SelectField label={t("settings.switch")} value={shop.id} onChange={switchShop}>{me.shops.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</SelectField></div>}
          {me.invitations.length > 0 && <div className="mb-6 border-y border-line-strong pt-4"><Invitations me={me} /></div>}
          <ErrorNote error={logout.error} />
          {unsent > 0 && <p className="mb-3 rounded-md bg-amber-soft px-3 py-2 font-medium text-amber">{t("offline.logout", { count: unsent })} <Link href="/waiting" className="underline underline-offset-4">{t("home.view_all")}</Link></p>}
          <div className="flex flex-wrap items-center gap-4">
            <Button onClick={() => setChanging(true)}>{t("password.change")}</Button>
            <Button busy={logout.isPending} disabled={unsent > 0} onClick={() => logout.mutate()}>{t("auth.logout")}</Button>
            <Link href="/setup" className="py-2 font-medium text-green underline underline-offset-4">{t("settings.new_shop")}</Link>
          </div>
        </Group>
      </div>
      {changing && <Dialog title={t("password.change")} onClose={() => setChanging(false)}><PasswordForm onDone={() => setChanging(false)} /></Dialog>}
    </>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return <section className="gap-8 px-4 py-6 md:grid md:grid-cols-[13rem_minmax(0,30rem)] lg:px-8"><h2 className="mb-3 text-lg font-semibold">{title}</h2><div>{children}</div></section>;
}

function ShopForm({ details }: { details: ShopDetails }) {
  const { t } = useI18n();
  const toast = useToast();
  const [form, setForm] = useState({ name: details.name, business_type: details.business_type, phone: details.phone ?? "", address: details.address ?? "", limit: trimQuantity(details.cashier_discount_limit) });
  const [negative, setNegative] = useState(details.allow_negative_stock);
  const set = (field: keyof typeof form) => (value: string) => setForm((f) => ({ ...f, [field]: value }));
  const limit = parseNumber(form.limit);
  const save = useSave(() => api("PATCH", "shop", {
    name: form.name.trim(), business_type: form.business_type, phone: form.phone.trim() || null, address: form.address.trim() || null, allow_negative_stock: negative, cashier_discount_limit: limit,
  }), { onSuccess: () => toast(t("common.saved")) });
  const fieldError = useFieldError(save.error);
  return (
    <form onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      <Group title={t("settings.shop")}>
        <div className="space-y-4">
          <TextField required label={t("setup.shop_name")} value={form.name} onChange={set("name")} maxLength={120} error={fieldError("name")} />
          <SelectField label={t("setup.type")} value={form.business_type} onChange={set("business_type")}>{shopTypes.map((v) => <option key={v} value={v}>{t(`type.${v}` as StringKey)}</option>)}</SelectField>
          <TextField optional type="tel" label={t("common.phone")} value={form.phone} onChange={set("phone")} error={fieldError("phone")} />
          <TextField optional label={t("common.address")} value={form.address} onChange={set("address")} maxLength={255} />
        </div>
      </Group>
      <Group title={t("settings.rules")}>
        <div className="space-y-4">
          <NumberField label={t("settings.discount")} value={form.limit} onChange={set("limit")} error={fieldError("cashier_discount_limit")} className="max-w-28" />
          <label className="flex cursor-pointer gap-3"><input type="checkbox" className="mt-1 size-5 accent-green" checked={negative} onChange={(e) => setNegative(e.target.checked)} /><span><span className="font-medium">{t("settings.negative")}</span><span className="block text-ink-2">{t("settings.negative.hint")}</span></span></label>
          <ErrorNote error={save.error} />
          <Button type="submit" look="primary" busy={save.isPending} disabled={!form.name.trim() || !limit}>{t("common.save")}</Button>
        </div>
      </Group>
    </form>
  );
}
