"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api, rememberShop, type Me } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useMe, useSave } from "@/lib/session";
import type { StringKey } from "@/lib/strings";
import { PasswordField } from "./password";
import { useToast } from "./providers";
import { Button, ErrorNote } from "./ui";

export function PasswordForm({ first, onDone }: { first?: boolean; onDone?: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const client = useQueryClient();
  // Someone who came with Google has no password to type.
  const none = useMe().data?.has_password === false;
  const [current, setCurrent] = useState("");
  const [password, setPassword] = useState("");
  const save = useSave(() => api<{ data: Me }>("POST", "auth/change-password", { ...(!none && { current }), password }), {
    onSuccess: ({ data }) => { client.setQueryData(["me"], data); toast(t("password.changed")); onDone?.(); },
  });
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      {first && <div><h1 className="text-3xl font-bold">{t("password.first")}</h1><p className="mt-1 text-ink-2">{t("password.first.lead")}</p></div>}
      {none ? <p>{t("password.set.lead")}</p> : <PasswordField label={t(first ? "team.password" : "password.current")} autoComplete="current-password" value={current} onChange={setCurrent} />}
      <PasswordField label={t("password.new")} autoComplete="new-password" hint={t("auth.password.hint")} value={password} onChange={setPassword} />
      <ErrorNote error={save.error} />
      <Button type="submit" look="primary" className="w-full" busy={save.isPending} disabled={(!none && !current) || password.length < 8}>{t(none ? "password.set" : "password.change")}</Button>
    </form>
  );
}

/** A shop asks to add someone who already has an account. Nothing happens until they answer. */
export function Invitations({ me }: { me: Me }) {
  const { t } = useI18n();
  const client = useQueryClient();
  const answer = useSave((input: { shop_id: string; accept: boolean }) => api<{ data: Me }>("POST", "auth/invitations", input), {
    onSuccess: ({ data }, input) => { if (input.accept) rememberShop(input.shop_id); client.setQueryData(["me"], data); },
  });
  return (
    <div className="divide-y divide-line">
      {me.invitations.map((invitation) => (
        <section key={invitation.shop_id} className="py-4 first:pt-0">
          <h2 className="text-xl font-semibold">{t("invite.title", { shop: invitation.name })}</h2>
          <p className="mt-1 mb-4 text-ink-2">{t("invite.body", { role: t(`role.${invitation.role}` as StringKey) })}</p>
          <div className="flex gap-2">
            <Button look="primary" busy={answer.isPending} onClick={() => answer.mutate({ shop_id: invitation.shop_id, accept: true })}>{t("invite.accept")}</Button>
            <Button disabled={answer.isPending} onClick={() => answer.mutate({ shop_id: invitation.shop_id, accept: false })}>{t("invite.decline")}</Button>
          </div>
        </section>
      ))}
      <ErrorNote error={answer.error} />
    </div>
  );
}
