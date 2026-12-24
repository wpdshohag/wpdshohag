"use client";

import { useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api, type Me } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useSave } from "@/lib/session";
import { GoogleSignIn, type NewGoogle } from "./google";
import { PasswordField } from "./password";
import { Button, ErrorNote, TextField, useFieldError } from "./ui";

type Props = { purpose: "register"; onGoogle: (person: NewGoogle) => void } | { purpose: "reset" } | { purpose: "google"; google: NewGoogle };
/** Sign-up and password reset: prove the phone number, then set a password. Someone new from Google proves the number and needs no password. */
export function VerifyForm(props: Props) {
  const { purpose } = props;
  const { t, count } = useI18n();
  const router = useRouter();
  const client = useQueryClient();
  const register = purpose === "register";
  const google = purpose === "google" ? props.google : null;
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

  const send = useSave(() => api<{ data: { test_code: string | null } }>("POST", "auth/otp", { phone: form.phone, purpose }), {
    onSuccess: ({ data }) => { setTestCode(data.test_code); setStep("code"); setWait(60); },
  });
  const finish = useSave(() => api<{ data: Me }>("POST", google ? "auth/google" : register ? "auth/register" : "auth/password", {
    phone: form.phone, code: digits(form.code), ...(google ? { credential: google.credential, nonce: google.nonce, name: form.name } : { password: form.password }), ...(register && { name: form.name }),
  }), {
    onSuccess: ({ data }) => { client.clear(); client.setQueryData(["me"], data); router.replace(data.shops.length ? "/" : "/setup"); },
  });
  const sendError = useFieldError(send.error);
  const finishError = useFieldError(finish.error);

  return (
    <>
      <h1 className="mb-6 text-3xl font-bold">{t(google ? "google.phone.title" : register ? "auth.signup.title" : "auth.reset.title")}</h1>
      {google && step === "phone" && <p className="mb-4">{t("google.phone.lead")}</p>}
      {step === "phone" ? (
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); send.mutate(); }}>
          <TextField type="tel" autoComplete="tel" required label={t("common.phone")} hint={t("auth.phone.hint")} value={form.phone} onChange={set("phone")} error={sendError("phone")} />
          <ErrorNote error={send.error} />
          <Button type="submit" look="primary" className="w-full text-lg" busy={send.isPending}>{t("auth.send_code")}</Button>
          {purpose !== "reset" && <p className="text-ink-2">{t("privacy.accept")} <Link href="/privacy" className="font-medium text-brand-ink underline underline-offset-4">{t("privacy.read")}</Link></p>}
        </form>
      ) : (
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); finish.mutate(); }}>
          {testCode
            ? <p role="status" className="rounded-md bg-amber-soft px-3 py-2 font-medium text-amber">{t("auth.code.test", { code: testCode })}</p>
            : <p>{t("auth.code.sent", { phone: form.phone })}</p>}
          <TextField autoFocus required inputMode="numeric" autoComplete="one-time-code" maxLength={6} label={t("auth.code")} value={form.code} onChange={set("code")} error={finishError("code")} className="num min-h-14 text-2xl tracking-[0.3em]" />
          {purpose !== "reset" && <TextField required autoComplete="name" label={t("auth.your_name")} value={form.name} onChange={set("name")} error={finishError("name")} maxLength={120} />}
          {!google && <PasswordField autoComplete="new-password" hint={t("auth.password.hint")} value={form.password} onChange={set("password")} error={finishError("password") && t("auth.password.hint")} />}
          <ErrorNote error={finish.error} />
          <Button type="submit" look="primary" className="w-full text-lg" busy={finish.isPending}>{t(google ? "auth.login" : register ? "auth.finish" : "common.save")}</Button>
          <ErrorNote error={send.error} />
          <Button className="w-full" busy={send.isPending} disabled={wait > 0} onClick={() => send.mutate()}>{wait > 0 ? t("auth.resend_in", { seconds: count(wait) }) : t("auth.resend")}</Button>
          <Button look="quiet" onClick={() => { setStep("phone"); setTestCode(null); finish.reset(); send.reset(); }}>{t("auth.change_phone")}</Button>
        </form>
      )}
      {purpose === "register" && step === "phone" && <GoogleSignIn onNew={props.onGoogle} />}
      <p className="pt-6 text-ink-2">{t("auth.have")} <Link href="/login" className="font-medium text-brand-ink underline underline-offset-4">{t("auth.login")}</Link></p>
    </>
  );
}

const digits = (value: string) => value.replace(/[০-৯]/g, (d) => String("০১২৩৪৫৬৭৮৯".indexOf(d)));
