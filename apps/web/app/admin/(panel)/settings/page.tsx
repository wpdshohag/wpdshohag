"use client";

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { PasswordField } from "@/components/password";
import { useToast } from "@/components/providers";
import { Button, ErrorNote, Loading, LoadError, NumberField, PageHead, TextField, useFieldError } from "@/components/ui";
import { useWords, type PlanName } from "@/lib/admin";
import { GoogleSettings } from "@/components/google-settings";
import { SmsSettings, type SmsAccount } from "@/components/sms-settings";
import { api, type AppInfo } from "@/lib/api";
import { parseNumber, trimQuantity } from "@/lib/money";
import { useSave } from "@/lib/session";

type PlanRow = PlanName & { monthly_price: string; max_products: number | null; max_staff: number | null; max_branches: number | null; monthly_sms: number; monthly_questions: number };
type Settings = { bkash: string | null; nagad: string | null; support_phone: string | null; support_email: string | null; sms: SmsAccount; google: AppInfo["google"]; plans: PlanRow[] };

export default function AdminSettings() {
  const { w } = useWords();
  const view = useQuery({ queryKey: ["admin", "settings"], queryFn: () => api<{ data: Settings }>("GET", "admin/settings").then((r) => r.data) });
  if (view.error) return <LoadError error={view.error} retry={() => view.refetch()} />;
  if (!view.data) return <Loading />;
  return (
    <>
      <PageHead title={w("সেটিংস", "Settings")} />
      <div className="divide-y divide-line border-y border-line bg-sheet [&>*]:px-4 [&>*]:py-6 lg:[&>*]:px-8">
        <SmsSettings account={view.data.sms} />
        <GoogleSettings google={view.data.google} />
        <Numbers settings={view.data} />
        <section>
          <h2 className="text-lg font-semibold">{w("প্ল্যান ও দাম", "Plans and prices")}</h2>
          <p className="mb-4 max-w-prose text-ink-2">{w("নতুন দাম এখন থেকে কার্যকর। যারা আগে কিনেছে তাদের মেয়াদ বদলায় না। সীমা খালি রাখলে যত খুশি।", "A new price counts from now on. Time already bought does not change. An empty limit means unlimited.")}</p>
          <div className="space-y-6">{view.data.plans.map((plan) => <PlanForm key={plan.id} plan={plan} />)}</div>
        </section>
        <Password />
      </div>
    </>
  );
}

function Numbers({ settings }: { settings: Settings }) {
  const { w } = useWords();
  const toast = useToast();
  const [form, setForm] = useState({ bkash: settings.bkash ?? "", nagad: settings.nagad ?? "", support_phone: settings.support_phone ?? "", support_email: settings.support_email ?? "" });
  const save = useSave(() => api("PATCH", "admin/settings", { bkash: form.bkash || null, nagad: form.nagad || null, support_phone: form.support_phone || null, support_email: form.support_email || null }), { onSuccess: () => toast(w("সেভ হয়েছে", "Saved")) });
  const error = useFieldError(save.error);
  const field = (name: keyof typeof form, label: string) => <TextField optional type="tel" label={label} value={form[name]} onChange={(value) => setForm({ ...form, [name]: value })} error={error(name)} />;
  return (
    <form className="space-y-4 [&>*:not(button)]:max-w-md" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      <div><h2 className="text-lg font-semibold">{w("টাকা ও যোগাযোগের নম্বর", "Payment and contact numbers")}</h2><p className="text-ink-2">{w("bKash বা Nagad নম্বর দিলে দোকানদার সেখানে টাকা পাঠিয়ে Transaction ID দিতে পারবেন। খালি থাকলে এই পথ বন্ধ।", "With a bKash or Nagad number, shops can send money there and give the transaction ID. Empty closes that way.")}</p></div>
      {field("bkash", "bKash")}{field("nagad", "Nagad")}{field("support_phone", w("সাহায্যের ফোন", "Support phone"))}
      <TextField optional type="email" label={w("সাহায্যের ইমেইল", "Support email")} hint={w("প্রাইভেসি পলিসির পাতায় সবাই দেখবে।", "Everyone sees it on the privacy page.")} value={form.support_email} onChange={(support_email) => setForm({ ...form, support_email })} error={error("support_email")} />
      <ErrorNote error={save.error} />
      <Button type="submit" look="primary" busy={save.isPending}>{w("সেভ করুন", "Save")}</Button>
    </form>
  );
}

function PlanForm({ plan }: { plan: PlanRow }) {
  const { w, planName } = useWords();
  const toast = useToast();
  const [form, setForm] = useState({ name_bn: plan.name_bn, name_en: plan.name_en, monthly_price: trimQuantity(plan.monthly_price), max_products: plan.max_products?.toString() ?? "", max_staff: plan.max_staff?.toString() ?? "", max_branches: plan.max_branches?.toString() ?? "", monthly_sms: String(plan.monthly_sms), monthly_questions: String(plan.monthly_questions) });
  const set = (name: keyof typeof form) => (value: string) => setForm((f) => ({ ...f, [name]: value }));
  const whole = (value: string) => (value === "" ? null : Number(parseNumber(value, 0)));
  const save = useSave(() => api("PATCH", `admin/plans/${plan.id}`, { name_bn: form.name_bn, name_en: form.name_en, monthly_price: parseNumber(form.monthly_price), max_products: whole(form.max_products), max_staff: whole(form.max_staff), max_branches: whole(form.max_branches), monthly_sms: whole(form.monthly_sms) ?? 0, monthly_questions: whole(form.monthly_questions) ?? 0 }), { onSuccess: () => toast(w("সেভ হয়েছে", "Saved")) });
  const error = useFieldError(save.error);
  const bad = !parseNumber(form.monthly_price) || [form.max_products, form.max_staff, form.max_branches, form.monthly_sms, form.monthly_questions].some((value) => value !== "" && parseNumber(value, 0) === null);
  return (
    <form aria-label={planName(plan)} className="border-t border-line pt-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      <div className="grid grid-cols-2 items-start gap-3 md:grid-cols-4">
        <TextField required label={w("নাম (বাংলা)", "Name (Bangla)")} value={form.name_bn} onChange={set("name_bn")} maxLength={60} />
        <TextField required label={w("নাম (ইংরেজি)", "Name (English)")} value={form.name_en} onChange={set("name_en")} maxLength={60} />
        <NumberField required disabled={plan.id === "free"} label={w("মাসে টাকা", "Taka a month")} value={form.monthly_price} onChange={set("monthly_price")} error={error("monthly_price")} />
        <NumberField decimals={0} label={w("পণ্য", "Products")} value={form.max_products} onChange={set("max_products")} error={error("max_products")} />
        <NumberField decimals={0} label={w("কর্মচারী", "Staff")} value={form.max_staff} onChange={set("max_staff")} error={error("max_staff")} />
        <NumberField decimals={0} label={w("শাখা", "Branches")} value={form.max_branches} onChange={set("max_branches")} error={error("max_branches")} />
        <NumberField decimals={0} label={w("মাসে SMS", "SMS a month")} value={form.monthly_sms} onChange={set("monthly_sms")} error={error("monthly_sms")} />
        <NumberField decimals={0} label={w("মাসে AI প্রশ্ন", "AI questions a month")} value={form.monthly_questions} onChange={set("monthly_questions")} error={error("monthly_questions")} />
      </div>
      <div className="mt-3 space-y-3"><ErrorNote error={save.error} /><Button type="submit" busy={save.isPending} disabled={bad}>{w(`${plan.name_bn} সেভ করুন`, `Save ${plan.name_en}`)}</Button></div>
    </form>
  );
}

function Password() {
  const { w } = useWords();
  const toast = useToast();
  const [current, setCurrent] = useState("");
  const [password, setPassword] = useState("");
  const save = useSave(() => api("POST", "admin/password", { current, password }), { onSuccess: () => { setCurrent(""); setPassword(""); toast(w("পাসওয়ার্ড বদলেছে", "Password changed")); } });
  return (
    <form className="space-y-4 [&>*:not(button)]:max-w-md" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      <h2 className="text-lg font-semibold">{w("নিজের পাসওয়ার্ড", "Your password")}</h2>
      <PasswordField label={w("এখনকার পাসওয়ার্ড", "Current password")} autoComplete="current-password" value={current} onChange={setCurrent} />
      <PasswordField label={w("নতুন পাসওয়ার্ড", "New password")} hint={w("কমপক্ষে ১২ অক্ষর", "At least 12 characters")} autoComplete="new-password" value={password} onChange={setPassword} />
      <ErrorNote error={save.error} />
      <Button type="submit" busy={save.isPending} disabled={!current || password.length < 12}>{w("পাসওয়ার্ড বদলান", "Change password")}</Button>
    </form>
  );
}
