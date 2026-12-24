import { queuedSales } from "./offline/store";

/** Addresses this site had before. Both reach the same server, so the API and sales kept on a phone go on working at the old one. */
const HOMES: Record<string, string> = { "dokanos.floeb.com": "https://khatapati.floeb.com" };

/** Put after the login address, so that page can say why it asks for the password again. */
export const MOVED = "#moved";

type Place = Pick<Location, "hostname" | "pathname" | "search" | "hash">;

/** The same page at the new address, or null when this already is the right one. The sign-in stays behind, so a shop goes to the login. */
export function newAddress({ hostname, pathname, search, hash }: Place, member: boolean): string | null {
  const home = HOMES[hostname];
  if (!home) return null;
  return member ? `${home}/login${MOVED}` : `${home}${pathname}${search}${hash}`;
}

/** Sales that have not reached the server can only be sent or settled from the address they were made at. */
export const mayLeave = async () => (await queuedSales()).every((sale) => sale.state === "synced");
