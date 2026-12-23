"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useWords } from "@/lib/admin";
import { api } from "@/lib/api";
import { useSave } from "@/lib/session";
import { useToast } from "./providers";
import { Button, Choice, ErrorNote, TextField, useFieldError } from "./ui";

type Provider = "bulksmsbd" | "smsnetbd";
export type SmsAccount = { connected: boolean; provider: Provider | null; typed_here: boolean; key_end: string | null; sender: string | null };

/** What the provider's answers mean, as far as staff can do something about them. */
const answers: Record<string, [string, string]> = {
  provider_1032: ["BulkSMSBD এই সার্ভারকে আটকে দিয়েছে। ওদের সাইটে Phone Book, তারপর IP White List থেকে IP যাচাই বন্ধ করুন বা এই সার্ভারের IP যোগ করুন।", "BulkSMSBD blocks this server. On their site, open Phone Book, then IP White List, and switch the check off or add this server's IP."],
  provider_1002: ["Sender ID ঠিক নেই।", "The sender ID is wrong."], provider_1007: ["অ্যাকাউন্টে টাকা নেই। রিচার্জ করুন।", "The account has no money left. Top it up."],
  provider_1006: ["ব্যালেন্সের মেয়াদ শেষ।", "The balance has expired."], provider_1011: ["API key ঠিক নেই।", "The API key is wrong."], provider_1031: ["অ্যাকাউন্ট এখনো যাচাই হয়নি।", "The account is not verified yet."],
  provider_1012: ["এই Sender ID দিয়ে শুধু বাংলা SMS যায়। নম্বরওয়ালা Sender ID দিন।", "This sender ID takes only Bangla messages. Use a numeric one."],
  provider_405: ["API key ঠিক নেই।", "The API key is wrong."], provider_413: ["Sender ID ঠিক নেই।", "The sender ID is wrong."], provider_417: ["অ্যাকাউন্টে টাকা নেই। রিচার্জ করুন।", "The account has no money left. Top it up."],
};

export function SmsSettings({ account }: { account: SmsAccount }) {
  const { w, money } = useWords();
  const toast = useToast();
  const client = useQueryClient();
  const [provider, setProvider] = useState<Provider>(account.provider ?? "bulksmsbd");
  const [key, setKey] = useState("");
  const [sender, setSender] = useState(account.sender ?? "");
  const [phone, setPhone] = useState("");
  const refresh = () => client.invalidateQueries({ queryKey: ["admin"] });
  const save = useSave(() => api("PUT", "admin/settings/sms", { provider, key: key.trim() || null, sender: sender.trim() || null }), { onSuccess: () => { setKey(""); refresh(); toast(w("সেভ হয়েছে", "Saved")); } });
  const remove = useSave(() => api("DELETE", "admin/settings/sms"), { onSuccess: () => { setSender(""); refresh(); toast(w("SMS বন্ধ হয়েছে", "SMS is off")); } });
  const test = useSave(() => api<{ data: { status: "sent" | "failed" | "unknown"; error: string | null } }>("POST", "admin/settings/sms/test", { phone }));
  const balance = useQuery({ queryKey: ["admin", "sms-balance", account.provider, account.key_end], enabled: account.connected, retry: false, queryFn: () => api<{ data: { balance: string | null } }>("GET", "admin/settings/sms/balance").then((r) => r.data.balance) });
  const error = useFieldError(save.error);
  const testError = useFieldError(test.error);
  const sameKey = account.typed_here && account.provider === provider;
  const result = test.data?.data;
  const meaning = result?.error ? answers[result.error] : undefined;

  return (
    <section className="space-y-6">
      <form className="space-y-4 [&>*:not(button)]:max-w-md" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <div>
          <h2 className="text-lg font-semibold">{w("SMS ও মোবাইলের কোড", "SMS and phone codes")}</h2>
          <p className="text-ink-2">
            {account.connected
              ? w("যুক্ত আছে। অ্যাকাউন্ট খোলা আর পাসওয়ার্ড ভোলার কোড এখন SMS-এ যায়।", "Connected. Codes for sign-up and forgotten passwords go out by SMS.")
              : w("অ্যাকাউন্ট যোগ করলেই অ্যাকাউন্ট খোলার কোড SMS-এ যাবে।", "Once an account is connected, sign-up codes go out by SMS.")}
          </p>
        </div>
        <Choice label={w("কোন কোম্পানি", "Provider")} value={provider} onChange={setProvider} options={[{ value: "bulksmsbd", label: "BulkSMSBD" }, { value: "smsnetbd", label: "sms.net.bd" }]} />
        <TextField required={!sameKey} optional={sameKey} type="password" autoComplete="off" spellCheck={false} label="API key" value={key} onChange={setKey} error={error("key")}
          hint={sameKey ? w(`সেভ করা আছে, শেষ চার অক্ষর ${account.key_end}। বদলাতে চাইলে নতুনটি লিখুন।`, `Saved, ending in ${account.key_end}. Type a new one to replace it.`) : provider === "bulksmsbd" ? w("BulkSMSBD-র Developers পাতা থেকে কপি করুন।", "Copy it from the Developers page of BulkSMSBD.") : w("sms.net.bd-র API পাতা থেকে কপি করুন।", "Copy it from the API page of sms.net.bd.")} />
        <TextField required={provider === "bulksmsbd"} optional={provider !== "bulksmsbd"} autoComplete="off" maxLength={20} label="Sender ID" value={sender} onChange={setSender} error={error("sender")} />
        <ErrorNote error={save.error} />
        <Button type="submit" look="primary" busy={save.isPending}>{w("SMS সেভ করুন", "Save SMS")}</Button>
      </form>
      {account.connected && (
        <div className="space-y-4 border-t border-line pt-4 [&>*]:max-w-md">
          <p>{w("ব্যালেন্স", "Balance")}: <strong className="num">{balance.data ? money(balance.data) : balance.isLoading ? "…" : w("জানা যায়নি", "not known")}</strong></p>
          <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); test.mutate(); }}>
            <div className="min-w-0 flex-1"><TextField required type="tel" label={w("পরীক্ষা করুন, নিজের নম্বরে", "Test it on your own number")} value={phone} onChange={setPhone} error={testError("phone")} /></div>
            <Button type="submit" busy={test.isPending}>{w("SMS পাঠান", "Send SMS")}</Button>
          </form>
          <ErrorNote error={test.error} />
          {result && (
            <p role="status" className={result.status === "sent" ? "text-green" : "text-khata"}>
              {result.status === "sent" ? w("কোম্পানি SMS নিয়েছে। ফোনে এসেছে কি না দেখুন।", "The provider took the SMS. Check that it reached the phone.")
                : result.status === "unknown" ? w("কোম্পানি স্পষ্ট উত্তর দেয়নি। ফোনে এসেছে কি না দেখুন।", "The provider gave no clear answer. Check the phone.")
                : meaning ? w(...meaning) : w(`SMS যায়নি। কোম্পানির উত্তর: ${result.error}`, `Not sent. The provider said: ${result.error}`)}
            </p>
          )}
          {account.typed_here && <Button look="quiet" busy={remove.isPending} onClick={() => remove.mutate()}>{w("SMS অ্যাকাউন্ট সরান", "Remove the SMS account")}</Button>}
          <ErrorNote error={remove.error} />
        </div>
      )}
    </section>
  );
}
