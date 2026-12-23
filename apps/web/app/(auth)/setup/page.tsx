"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Button, Choice, ErrorNote, NumberField, TextField, useFieldError } from "@/components/ui";
import { api, ApiError, rememberShop } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { parseNumber } from "@/lib/money";
import { useMe, useSave } from "@/lib/session";
import { shopTypes } from "@/lib/shop-types";
import type { StringKey } from "@/lib/strings";


export default function SetupPage() {
  const { t } = useI18n();
  const router = useRouter();
  const client = useQueryClient();
  const me = useMe();
  const signedOut = me.error instanceof ApiError && me.error.status === 401;
  useEffect(() => { if (signedOut) router.replace("/login"); }, [signedOut, router]);

  const [form, setForm] = useState({ name: "", address: "", opening_cash: "" });
  const [type, setType] = useState<(typeof shopTypes)[number]>("grocery");
  const set = (field: keyof typeof form) => (value: string) => setForm((f) => ({ ...f, [field]: value }));
  const cash = form.opening_cash === "" ? null : parseNumber(form.opening_cash);
  const create = useSave(() => api<{ data: { id: string } }>("POST", "shops", {
    name: form.name.trim(), business_type: type, phone: me.data?.phone, address: form.address.trim() || null, opening_cash: cash,
  }), { onSuccess: async ({ data }) => { rememberShop(data.id); await client.refetchQueries({ queryKey: ["me"] }); router.replace("/"); } });
  const fieldError = useFieldError(create.error);

  return (
    <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); create.mutate(); }}>
      <div>
        <h1 className="text-3xl font-bold">{t("setup.title")}</h1>
        <p className="mt-1 text-ink-2">{t("setup.lead")}</p>
      </div>
      <TextField autoFocus required label={t("setup.shop_name")} value={form.name} onChange={set("name")} maxLength={120} error={fieldError("name")} />
      <Choice label={t("setup.type")} value={type} onChange={setType} options={shopTypes.map((value) => ({ value, label: t(`type.${value}` as StringKey) }))} />
      <TextField optional label={t("common.address")} value={form.address} onChange={set("address")} maxLength={255} />
      <NumberField optional label={t("setup.cash")} hint={t("setup.cash.hint")} value={form.opening_cash} onChange={set("opening_cash")} error={fieldError("opening_cash")} />
      <ErrorNote error={create.error} />
      <Button type="submit" look="primary" className="w-full text-lg" busy={create.isPending} disabled={!form.name.trim() || (form.opening_cash !== "" && cash === null)}>{t("setup.create")}</Button>
    </form>
  );
}
