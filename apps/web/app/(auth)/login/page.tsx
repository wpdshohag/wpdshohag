"use client";

import { useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useSyncExternalStore } from "react";
import { GoogleSignIn, type NewGoogle } from "@/components/google";
import { PasswordField } from "@/components/password";
import { Button, ErrorNote, TextField } from "@/components/ui";
import { VerifyForm } from "@/components/verify-form";
import { api, type Me } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { rememberMe } from "@/lib/offline/store";
import { MOVED } from "@/lib/moved";
import { useSave } from "@/lib/session";

const never = () => () => {};

export default function LoginPage() {
  const { t } = useI18n();
  const router = useRouter();
  const client = useQueryClient();
  const moved = useSyncExternalStore(never, () => location.hash === MOVED, () => false);
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [google, setGoogle] = useState<NewGoogle | null>(null);
  const login = useSave(() => api<{ data: Me }>("POST", "auth/login", { phone, password }), {
    onSuccess: ({ data }) => { client.clear(); client.setQueryData(["me"], data); void rememberMe(data).catch(() => {}); router.replace("/"); },
  });

  if (google) return <VerifyForm purpose="google" google={google} />;
  return (<>
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); login.mutate(); }}>
      <h1 className="mb-6 text-3xl font-bold">{t("auth.login.title")}</h1>
      {moved && <p className="rounded-md bg-brand-soft px-4 py-3">{t("auth.moved")}</p>}
      <TextField type="tel" autoComplete="username" required label={t("common.phone")} value={phone} onChange={setPhone} />
      <PasswordField autoComplete="current-password" value={password} onChange={setPassword} />
      <ErrorNote error={login.error} />
      <Button type="submit" look="primary" className="w-full text-lg" busy={login.isPending}>{t("auth.login")}</Button>
      <p className="flex flex-wrap justify-between gap-2 pt-2">
        <Link className="py-2 font-medium text-brand-ink underline underline-offset-4" href="/signup">{t("auth.signup")}</Link>
        <Link className="py-2 text-ink-2 underline underline-offset-4" href="/reset">{t("auth.forgot")}</Link>
      </p>
    </form>
    <GoogleSignIn onNew={setGoogle} />
  </>);
}
