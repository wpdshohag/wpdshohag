"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { api, type AppInfo, type Me } from "@/lib/api";
import { ApiError } from "@/lib/errors";
import { useI18n } from "@/lib/i18n";
import { rememberMe } from "@/lib/offline/store";
import { useSave } from "@/lib/session";
import { useTheme } from "@/lib/theme";
import { PasswordField } from "./password";
import { useToast } from "./providers";
import { Button, Dialog, ErrorNote } from "./ui";

type Answer = { credential: string; nonce: string };
/** A Google account that nobody has here yet. A mobile number comes next. */
export type NewGoogle = Answer & { name: string };
type Identity = {
  initialize: (options: { client_id: string; nonce: string; ux_mode: "popup"; callback: (answer: { credential: string }) => void }) => void;
  renderButton: (box: HTMLElement, options: Record<string, string | number>) => void;
};
const identity = () => (window as { google?: { accounts?: { id?: Identity } } }).google?.accounts?.id;

let loading: Promise<void> | null = null;
const load = () => (loading ??= new Promise<void>((resolve, reject) => {
  const script = document.createElement("script");
  script.src = "https://accounts.google.com/gsi/client";
  script.onload = () => resolve();
  script.onerror = () => { loading = null; script.remove(); reject(new Error("Google is not reachable")); };
  document.head.append(script);
}));

/** Asked without cookies. An answer with a new session could otherwise cross the one that a login is just getting. */
async function appInfo(): Promise<AppInfo> {
  const response = await fetch("/api/v1/app", { credentials: "omit", headers: { Accept: "application/json" } });
  if (!response.ok) throw new Error(`app: ${response.status}`);
  return (await response.json()).data;
}
const useGoogle = () => useQuery({ queryKey: ["app"], staleTime: Infinity, retry: false, queryFn: appInfo }).data?.google ?? null;
/** Google refuses to sign anyone in inside the window of another app, such as our first Android app. */
const insideApp = () => /; wv\)/.test(navigator.userAgent);

/** Google draws this button itself. Nothing is loaded from Google until the platform has turned it on. */
function GoogleButton({ divided, onAnswer }: { divided?: boolean; onAnswer: (answer: Answer) => void }) {
  const { t, language } = useI18n();
  const dark = useTheme() === "dark";
  const google = useGoogle();
  const box = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const answer = useEffectEvent(onAnswer);
  const client = google?.client_id;
  useEffect(() => {
    if (!client || insideApp()) return;
    let gone = false;
    load().then(() => {
      if (gone || !box.current) return;
      const nonce = crypto.randomUUID();
      identity()?.initialize({ client_id: client, nonce, ux_mode: "popup", callback: ({ credential }) => { if (!gone) answer({ credential, nonce }); } });
      box.current.replaceChildren();
      setReady(true);
      identity()?.renderButton(box.current, { type: "standard", theme: dark ? "filled_black" : "outline", size: "large", text: "continue_with", logo_alignment: "center", width: Math.min(400, box.current.parentElement!.clientWidth), locale: language });
    }).catch(() => {});
    return () => { gone = true; };
  }, [client, dark, language]);
  return (
    <div className={ready ? undefined : "h-0 overflow-hidden"}>
      {ready && divided && <p className="mb-4 flex items-center gap-3 text-ink-2 before:h-px before:flex-1 before:bg-line-strong after:h-px after:flex-1 after:bg-line-strong">{t("google.or")}</p>}
      <div ref={box} className="flex min-h-11 justify-center [color-scheme:light]" />
    </div>
  );
}

/** The way in with Google on the login and sign-up pages. */
export function GoogleSignIn({ onNew }: { onNew: (person: NewGoogle) => void }) {
  const router = useRouter();
  const client = useQueryClient();
  const enter = useSave((answer: Answer) => api<{ data: Me }>("POST", "auth/google", answer), {
    onSuccess: ({ data }) => { client.clear(); client.setQueryData(["me"], data); void rememberMe(data).catch(() => {}); router.replace("/"); },
    onError: (error, answer) => { if (error instanceof ApiError && error.code === "google_new") onNew({ ...answer, name: error.details.name ?? "" }); },
  });
  const fresh = enter.error instanceof ApiError && enter.error.code === "google_new";
  return <div className="space-y-3 pt-4"><GoogleButton divided onAnswer={enter.mutate} />{!fresh && <ErrorNote error={enter.error} />}</div>;
}

/** In the settings: connect a Google account, or take it off again. */
export function GoogleAccount({ me, onPassword }: { me: Me; onPassword: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const client = useQueryClient();
  const google = useGoogle();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const close = () => { setOpen(false); setPassword(""); link.reset(); unlink.reset(); };
  const done = ({ data }: { data: Me }) => { client.setQueryData(["me"], data); close(); toast(t("common.saved")); };
  const link = useSave((answer: Answer) => api<{ data: Me }>("PUT", "auth/google", { ...answer, password }), { onSuccess: done });
  const unlink = useSave(() => api<{ data: Me }>("DELETE", "auth/google"), { onSuccess: done });
  if (!google && !me.google) return null;
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-1">
        <p>{t("google.title")}: <span className="font-medium">{me.google ?? t("google.none")}</span></p>
        <button type="button" className="min-h-11 font-medium text-brand-ink underline underline-offset-4" onClick={() => setOpen(true)}>{t(me.google ? "google.unlink" : "google.link")}</button>
      </div>
      {open && (
        <Dialog title={t(me.google ? "google.unlink" : "google.link")} onClose={close}>
          <div className="space-y-4">
            {me.has_password === false ? <><p>{t("google.password_first")}</p><Button look="primary" onClick={() => { close(); onPassword(); }}>{t("password.set")}</Button></>
              : me.google ? <><p>{t("google.unlink.lead", { email: me.google })}</p><ErrorNote error={unlink.error} /><Button busy={unlink.isPending} onClick={() => unlink.mutate()}>{t("google.unlink")}</Button></>
              : <><p>{t("google.link.lead")}</p><PasswordField autoComplete="current-password" value={password} onChange={setPassword} />{password && <GoogleButton onAnswer={link.mutate} />}<ErrorNote error={link.error} /></>}
          </div>
        </Dialog>
      )}
    </>
  );
}
