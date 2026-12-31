"use client";

import clsx from "clsx";
import { ImagePlus } from "lucide-react";
import { useRef, useState } from "react";
import { api, type Me, type ShopDetails } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useSave, useSession } from "@/lib/session";
import { shrinkLogo, useShopLogo } from "@/lib/shop-logo";
import { shopTypes } from "@/lib/shop-types";
import type { StringKey } from "@/lib/strings";
import { useToast } from "./providers";
import { Button, Dialog, ErrorNote, SelectField, TextField, useFieldError } from "./ui";

/** A logo stands on white, as on paper, because many are drawn for it. */
export function ShopLogo({ image, className }: { image: string; className?: string }) {
  // eslint-disable-next-line @next/next/no-img-element -- a data address, already small
  return <img src={image} alt="" className={clsx("shrink-0 rounded-md bg-white object-contain", className)} />;
}

/** The logo at the top of a paper. A receipt printer has only black, so it stays small. */
export function PaperLogo({ className }: { className?: string }) {
  const image = useShopLogo();
  // eslint-disable-next-line @next/next/no-img-element -- a data address, already small
  return image && <img src={image} alt="" data-shop-logo className={clsx("object-contain", className)} />;
}

export function LogoField() {
  const { t } = useI18n();
  const { shop } = useSession();
  const toast = useToast();
  const image = useShopLogo();
  const chooser = useRef<HTMLInputElement>(null);
  const [asking, setAsking] = useState(false);
  const put = useSave(async (file: File) => api("PUT", "shop/logo", { image: await shrinkLogo(file) }), { onSuccess: () => toast(t("common.saved")) });
  const remove = useSave(() => api("DELETE", "shop/logo"), { onSuccess: () => { setAsking(false); toast(t("logo.removed")); } });
  const choose = () => chooser.current?.click();
  return (
    <div>
      <div className="flex items-center gap-4">
        <button type="button" onClick={choose} disabled={put.isPending} aria-label={t(shop.logo ? "logo.change" : "logo.add")}
          className={clsx("grid size-22 shrink-0 place-items-center overflow-hidden rounded-lg border disabled:opacity-50", image ? "border-line bg-white" : "border-dashed border-line-strong bg-sunk text-ink-2 hover:text-ink")}>
          {image ? <ShopLogo image={image} className="size-20" /> : <ImagePlus size={26} strokeWidth={1.7} aria-hidden />}
        </button>
        <div className="min-w-0">
          <p className="font-medium">{t("logo.title")}</p>
          <p className="text-sm text-ink-2">{t("logo.hint")}</p>
          <div className="mt-2 flex flex-wrap gap-x-2 gap-y-2">
            <Button busy={put.isPending} onClick={choose}>{t(shop.logo ? "logo.change" : "logo.add")}</Button>
            {shop.logo && <Button look="quiet" className="text-khata" disabled={put.isPending} onClick={() => setAsking(true)}>{t("logo.remove")}</Button>}
          </div>
        </div>
      </div>
      <input ref={chooser} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" data-logo-file
        onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ""; if (file) put.mutate(file); }} />
      {!!put.error && <div className="mt-3"><ErrorNote error={put.error} /></div>}
      {asking && (
        <Dialog title={t("logo.remove")} onClose={() => setAsking(false)}>
          <p className="mb-4">{t("logo.remove.body")}</p>
          <ErrorNote error={remove.error} />
          <Button look="danger" className="w-full" busy={remove.isPending} onClick={() => remove.mutate()}>{t("logo.remove")}</Button>
        </Dialog>
      )}
    </div>
  );
}

/** What customers see of the shop. */
export function ShopProfile({ details }: { details: ShopDetails }) {
  const { t } = useI18n();
  const toast = useToast();
  const [form, setForm] = useState({ name: details.name, business_type: details.business_type, phone: details.phone ?? "", address: details.address ?? "" });
  const set = (field: keyof typeof form) => (value: string) => setForm((f) => ({ ...f, [field]: value }));
  const save = useSave(() => api("PATCH", "shop", { name: form.name.trim(), business_type: form.business_type, phone: form.phone.trim() || null, address: form.address.trim() || null }), { onSuccess: () => toast(t("common.saved")) });
  const fieldError = useFieldError(save.error);
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      <LogoField />
      <TextField required label={t("setup.shop_name")} value={form.name} onChange={set("name")} maxLength={120} error={fieldError("name")} />
      <SelectField label={t("setup.type")} value={form.business_type} onChange={set("business_type")}>{shopTypes.map((v) => <option key={v} value={v}>{t(`type.${v}` as StringKey)}</option>)}</SelectField>
      <TextField optional type="tel" label={t("common.phone")} value={form.phone} onChange={set("phone")} error={fieldError("phone")} />
      <TextField optional label={t("common.address")} value={form.address} onChange={set("address")} maxLength={255} />
      <ErrorNote error={save.error} />
      <Button type="submit" look="primary" busy={save.isPending} disabled={!form.name.trim()}>{t("profile.save")}</Button>
    </form>
  );
}

/** A person's own name, as receipts and colleagues show it. */
export function OwnName({ me, onClose }: { me: Me; onClose: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const [name, setName] = useState(me.name);
  const save = useSave(() => api("PATCH", "auth/me", { name: name.trim() }), { onSuccess: () => { toast(t("common.saved")); onClose(); } });
  const fieldError = useFieldError(save.error);
  return (
    <Dialog title={t("profile.own_name")} onClose={onClose}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <TextField required autoFocus autoComplete="name" label={t("common.name")} hint={t("profile.own_name.hint")} value={name} onChange={setName} maxLength={120} error={fieldError("name")} />
        <ErrorNote error={save.error} />
        <Button type="submit" look="primary" className="w-full" busy={save.isPending} disabled={!name.trim()}>{t("common.save")}</Button>
      </form>
    </Dialog>
  );
}
