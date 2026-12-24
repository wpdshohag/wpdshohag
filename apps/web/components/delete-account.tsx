"use client";

import { useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { api, rememberShop } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useQueue } from "@/lib/offline/hooks";
import { forgetDevice } from "@/lib/offline/store";
import { useSave } from "@/lib/session";
import { PasswordField } from "./password";
import { Button, Dialog, ErrorNote, TextField } from "./ui";

/** Google Play asks for a public page that deletes an account without the app. The server waits two weeks, and signing in takes it back. */
export function DeleteAccount() {
  const { t } = useI18n();
  const client = useQueryClient();
  // Sales that only this device has would be lost with the sign-in.
  const unsent = useQueue().filter((sale) => sale.state !== "synced").length;
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [asking, setAsking] = useState(false);
  const remove = useSave(() => api("POST", "auth/delete", { phone, password }), {
    onSuccess: async () => { setPassword(""); await forgetDevice().catch(() => {}); rememberShop(null); client.clear(); },
    onError: () => setAsking(false),
  });
  const link = "py-2 font-medium text-brand-ink underline underline-offset-4";
  if (remove.isSuccess) return (
    <div role="status" className="space-y-4">
      <h1 className="text-3xl font-bold">{t("delete.title")}</h1>
      <p className="text-lg font-medium">{t("delete.done")}</p>
      <p className="text-ink-2">{t("delete.wait")}</p>
    </div>
  );
  return (<>
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); remove.reset(); setAsking(true); }}>
      <h1 className="text-3xl font-bold">{t("delete.title")}</h1>
      <p className="text-lg">{t("delete.lead")}</p>
      <ul className="list-disc space-y-2 pl-5 text-ink-2">{(["delete.shop", "delete.staff", "delete.wait"] as const).map((key) => <li key={key}>{t(key)}</li>)}</ul>
      {unsent > 0 && <p className="rounded-md bg-amber-soft px-3 py-2 font-medium text-amber">{t("offline.logout", { count: unsent })}</p>}
      {/* A browser that fills in the saved number and password would leave one tap between a shop and its deletion. */}
      <TextField type="tel" autoComplete="off" required label={t("common.phone")} value={phone} onChange={setPhone} />
      <PasswordField autoComplete="new-password" value={password} onChange={setPassword} />
      <ErrorNote error={remove.error} />
      <Button type="submit" look="danger" className="w-full text-lg" busy={remove.isPending} disabled={unsent > 0}>{t("delete.do")}</Button>
      <p className="flex flex-wrap justify-between gap-x-4 pt-2"><Link className={link} href="/reset">{t("delete.forgot")}</Link><Link className={link} href="/privacy#delete">{t("delete.more")}</Link></p>
    </form>
    {asking && (
      <Dialog title={t("delete.sure")} onClose={() => { if (!remove.isPending) setAsking(false); }}>
        <p>{t("delete.sure.body", { phone })}</p>
        <div className="mt-5 flex flex-wrap gap-3">
          <Button look="danger" busy={remove.isPending} onClick={() => remove.mutate()}>{t("delete.yes")}</Button>
          <Button data-focus disabled={remove.isPending} onClick={() => setAsking(false)}>{t("common.cancel")}</Button>
        </div>
      </Dialog>
    )}
  </>);
}
