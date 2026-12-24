"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useWords } from "@/lib/admin";
import { api, type AppInfo } from "@/lib/api";
import { useSave } from "@/lib/session";
import { useToast } from "./providers";
import { Button, ErrorNote, TextField, useFieldError } from "./ui";

/** Signing in with Google works once the client ID from Google Cloud stands here. It is public, so it can be shown again. */
export function GoogleSettings({ google }: { google: AppInfo["google"] }) {
  const { w } = useWords();
  const toast = useToast();
  const client = useQueryClient();
  const [id, setId] = useState(google?.client_id ?? "");
  const [android, setAndroid] = useState(google?.android ?? false);
  const save = useSave(() => api("PUT", "admin/settings/google", { client_id: id.trim() || null, android }), { onSuccess: () => { void client.invalidateQueries({ queryKey: ["admin"] }); toast(w("সেভ হয়েছে", "Saved")); } });
  const error = useFieldError(save.error);
  return (
    <form className="space-y-4 [&>*:not(button)]:max-w-xl" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      <div>
        <h2 className="text-lg font-semibold">{w("Google দিয়ে লগইন", "Sign in with Google")}</h2>
        <p className="text-ink-2">{w("Google Cloud থেকে Web application ধরনের Client ID এনে এখানে বসালে লগইন পাতায় Google বাটন আসবে। খালি রাখলে বন্ধ।", "Paste a Client ID of the type Web application from Google Cloud, and the login page shows the Google button. Empty turns it off.")} <a className="font-medium text-brand-ink underline underline-offset-4" href="https://console.cloud.google.com/auth/clients" target="_blank" rel="noreferrer">{w("Google Cloud খুলুন", "Open Google Cloud")}</a></p>
      </div>
      <TextField optional autoComplete="off" spellCheck={false} label="Client ID" placeholder="1234-abc.apps.googleusercontent.com" hint={w("এখানে Client secret বসাবেন না, সেটা লাগে না।", "Do not paste the client secret. It is not needed.")} value={id} onChange={setId} error={error("client_id") && w("Client ID শেষ হয় .apps.googleusercontent.com দিয়ে।", "A client ID ends in .apps.googleusercontent.com.")} />
      <label className="flex min-h-11 items-start gap-3"><input type="checkbox" className="mt-1 size-5 accent-brand" checked={android} onChange={(e) => setAndroid(e.target.checked)} /><span>{w("Android অ্যাপেও দেখান", "Show it in the Android app too")}<span className="block text-ink-2">{w("আগে Google Cloud-এ অ্যাপের Android Client ID বানান, নইলে অ্যাপে বাটনটি কাজ করবে না।", "Make the Android client IDs in Google Cloud first, or the button fails in the app.")}</span></span></label>
      <ErrorNote error={save.error} />
      <Button type="submit" look="primary" busy={save.isPending}>{w("Google সেভ করুন", "Save Google")}</Button>
    </form>
  );
}
