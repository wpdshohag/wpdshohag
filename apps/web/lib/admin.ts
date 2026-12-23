import { useI18n } from "./i18n";
import type { PlanStatus } from "./api";

export type Admin = { id: string; name: string; email: string };
export type PlanName = { id: string; name_bn: string; name_en: string };
export type AdminShop = {
  id: string; name: string; business_type: string; created_at: string; last_used_on: string | null; is_blocked: boolean;
  owner: { name: string; phone: string } | null; plan: PlanName & { status: PlanStatus; ends_at: string | null };
};
export type AdminEvent = { id: string; action: string; data: Record<string, unknown> | null; created_at: string; admin: string | null; shop?: { id: string; name: string } | null };

/** The panel's words sit next to their screens, so shops do not download them. */
export function useWords() {
  const i18n = useI18n();
  const bangla = i18n.language === "bn";
  return { ...i18n, w: (bn: string, en: string) => (bangla ? bn : en), planName: (plan: PlanName) => (bangla ? plan.name_bn : plan.name_en) };
}

const actions: Record<string, [string, string]> = {
  "admin.signed_in": ["সাইন ইন", "Signed in"], "admin.password_changed": ["পাসওয়ার্ড বদল", "Changed password"], "shop.days_given": ["ফ্রি দিন দিয়েছেন", "Gave free days"],
  "shop.blocked": ["দোকান বন্ধ করেছেন", "Blocked shop"], "shop.unblocked": ["দোকান খুলেছেন", "Unblocked shop"], "payment.approved": ["টাকা মেনে নিয়েছেন", "Approved payment"],
  "payment.refused": ["টাকা পাননি বলেছেন", "Refused payment"], "ticket.closed": ["প্রশ্ন শেষ করেছেন", "Closed question"], "sms.connected": ["SMS অ্যাকাউন্ট যোগ", "Connected SMS"], "sms.removed": ["SMS অ্যাকাউন্ট সরানো", "Removed SMS"], "sms.tested": ["পরীক্ষার SMS", "Sent test SMS"], "settings.updated": ["সেটিংস বদল", "Changed settings"], "plan.updated": ["প্ল্যান বদল", "Changed plan"],
};
export const actionName = (action: string, bangla: boolean) => actions[action]?.[bangla ? 0 : 1] ?? action;
/** The details of an event as short text. */
export const eventDetails = (data: AdminEvent["data"]) => Object.entries(data ?? {}).filter(([, value]) => value !== null && value !== "").map(([key, value]) => `${key}: ${value}`).join(", ");
