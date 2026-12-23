import { api } from "./api";

export type Notice = { id: string; kind: string; data: Record<string, string | number> | null; created_at: string; is_new: boolean };
export const loadNotices = () => api<{ data: Notice[]; meta: { new: number } }>("GET", "notices");

/** Where a piece of news leads. */
export const noticeLinks: Record<string, string> = {
  day_summary: "/reports", dues_today: "/customers?filter=promised", low_stock: "/products?filter=low", expiring: "/products/expiry",
  plan_ending: "/plan", plan_ended: "/plan", payment_received: "/plan", payment_refused: "/plan", days_given: "/plan", sms_used_up: "/plan", support_reply: "/support",
};
