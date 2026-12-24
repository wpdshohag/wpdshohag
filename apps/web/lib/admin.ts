import { useQuery } from "@tanstack/react-query";
import { api, type PlanStatus } from "./api";
import { useI18n } from "./i18n";

export type Admin = { id: string; name: string; email: string };
export type PlanName = { id: string; name_bn: string; name_en: string };
export type AdminShop = {
  id: string; name: string; business_type: string; created_at: string; last_used_on: string | null; is_blocked: boolean;
  owner: { name: string; phone: string } | null; plan: PlanName & { status: PlanStatus; ends_at: string | null };
  care: { reason: "grace" | "plan_ending" | "trial_ending" | "quiet"; date: string } | null;
};
export type AdminEvent = { id: string; action: string; data: Record<string, unknown> | null; created_at: string; admin: string | null; shop?: { id: string; name: string } | null };

export type Waiting = { payments: number; tickets: number };
/** Work that waits for us. Asked again by itself, so a payment that comes in shows without a reload. */
export const useWaiting = () => useQuery({ queryKey: ["admin", "waiting"], refetchInterval: 60_000, queryFn: () => api<{ data: Waiting }>("GET", "admin/waiting").then((r) => r.data) });

/** The panel's words sit next to their screens, so shops do not download them. */
export function useWords() {
  const i18n = useI18n();
  const bangla = i18n.language === "bn";
  return { ...i18n, w: (bn: string, en: string) => (bangla ? bn : en), planName: (plan: PlanName) => (bangla ? plan.name_bn : plan.name_en) };
}

const actions: Record<string, [string, string]> = {
  "admin.signed_in": ["সাইন ইন", "Signed in"], "admin.password_changed": ["পাসওয়ার্ড বদল", "Changed password"], "shop.days_given": ["ফ্রি দিন দিয়েছেন", "Gave free days"],
  "shop.blocked": ["দোকান বন্ধ করেছেন", "Blocked shop"], "shop.unblocked": ["দোকান খুলেছেন", "Unblocked shop"], "shop.erased": ["দোকান চিরতরে মুছেছেন", "Erased shop for good"], "payment.approved": ["টাকা মেনে নিয়েছেন", "Approved payment"],
  "payment.refused": ["টাকা পাননি বলেছেন", "Refused payment"], "ticket.closed": ["প্রশ্ন শেষ করেছেন", "Closed question"], "sms.connected": ["SMS অ্যাকাউন্ট যোগ", "Connected SMS"], "sms.removed": ["SMS অ্যাকাউন্ট সরানো", "Removed SMS"], "sms.tested": ["পরীক্ষার SMS", "Sent test SMS"], "google.updated": ["Google লগইন বদল", "Changed Google sign-in"], "settings.updated": ["সেটিংস বদল", "Changed settings"], "plan.updated": ["প্ল্যান বদল", "Changed plan"],
};
export const actionName = (action: string, bangla: boolean) => actions[action]?.[bangla ? 0 : 1] ?? action;
const details: Record<string, [string, string]> = {
  plan: ["প্ল্যান", "Plan"], days: ["দিন", "Days"], reason: ["কারণ", "Reason"], number: ["বিল", "Bill"], amount: ["টাকা", "Amount"], transaction_id: ["Transaction ID", "Transaction ID"], note: ["কারণ", "Note"],
  subject: ["বিষয়", "Subject"], bkash: ["bKash", "bKash"], nagad: ["Nagad", "Nagad"], support_phone: ["সাহায্যের ফোন", "Support phone"], support_email: ["সাহায্যের ইমেইল", "Support email"], provider: ["প্রতিষ্ঠান", "Provider"], sender: ["প্রেরক", "Sender"], status: ["অবস্থা", "Status"],
  name: ["দোকান", "Shop"], sales: ["বিক্রি", "Sales"], name_bn: ["বাংলা নাম", "Bangla name"], name_en: ["ইংরেজি নাম", "English name"], monthly_price: ["মাসের দাম", "Monthly price"], max_products: ["পণ্যের সীমা", "Product limit"], max_staff: ["কর্মচারীর সীমা", "Staff limit"],
  max_branches: ["শাখার সীমা", "Branch limit"], monthly_sms: ["মাসে SMS", "SMS a month"], monthly_questions: ["মাসে প্রশ্ন", "Questions a month"],
};
/** The details of an event as short text. */
export const eventDetails = (data: AdminEvent["data"], bangla: boolean) =>
  Object.entries(data ?? {}).filter(([, value]) => value !== null && value !== "").map(([key, value]) => `${details[key]?.[bangla ? 0 : 1] ?? key}: ${value}`).join(", ");
