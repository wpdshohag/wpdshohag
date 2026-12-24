import type { Party, Product, Sale } from "../api";

/** The body of POST /sales. It is stored and sent again exactly as it was first tried. */
export type SaleBody = {
  client_id: string; quote_id?: string; seller_id?: string | null; customer_id: string | null; new_customer?: { name: string; phone: string }; due_date?: string | null; invoice_discount: string;
  items: { variant_id: string | null; name?: string; quantity: string; unit_price: string; serials?: string[] }[];
  instalments?: { due_on: string; amount: string }[];
  payments: { method: string; amount: string; reference?: string | null }[];
  offline?: true; sold_at?: string;
};
export type QueuedSale = {
  id: string; userId: string; shopId: string; branchId?: string; soldAt: string; body: SaleBody; view: Sale;
  state: "pending" | "failed" | "synced"; error?: { code: string; message: string; details: Record<string, string> }; serverId?: string;
};
/** Someone who earns a share of their sales. */
export type Seller = { id: string; name: string; me: boolean };
export type Snapshot = {
  key: string; at: number; shop: Sale["shop"]; products: Product[]; customers: Party[]; categories: { id: string; name: string }[];
  /** Copies made before commissions existed have none. */
  sellers?: Seller[];
};

/** Stock and receipts belong to a branch, so each branch of a shop has its own copy. */
export type Place = { userId: string; shopId: string; branchId?: string };
export const snapshotKey = ({ userId, shopId, branchId }: Place) => [userId, shopId, branchId].filter(Boolean).join(":");
