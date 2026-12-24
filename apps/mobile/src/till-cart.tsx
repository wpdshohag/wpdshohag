import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { read, remove, write } from "./disk";
import { emptyCart, isBlank, type Cart } from "./cart";
import { useI18n } from "./i18n";
import { newClientId, useSession } from "./session";
import { queuedSale, snapshotKey } from "./store";
import { useToast } from "./ui";

type Till = { cart: Cart; change: (patch: Partial<Cart> | ((cart: Cart) => Partial<Cart>)) => void; clear: () => void };
const Context = createContext<Till | null>(null);
export function useTill() {
  const till = useContext(Context);
  if (!till) throw new Error("useTill needs TillProvider");
  return till;
}

/** Holds the bill for all screens. It is also kept on the phone, because Android may close the app while the shopkeeper takes a call. */
export function TillProvider({ children }: { children: ReactNode }) {
  const { place } = useSession();
  const { o } = useI18n();
  const toast = useToast();
  const key = snapshotKey(place);
  const [cart, setCart] = useState(() => emptyCart(newClientId()));
  const loaded = useRef(false);

  useEffect(() => {
    void read<Cart>("draft", key).then(async (kept) => {
      // The sale may have been made just before the app closed.
      if (kept && !isBlank(kept) && !(await queuedSale(kept.clientId))) {
        setCart((now) => { if (!isBlank(now)) return now; toast(o("bill.kept")); return kept; });
      }
    }).catch(() => {}).finally(() => { loaded.current = true; });
    // Once per shop: the provider starts anew when the shop or branch changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!loaded.current) return;
    if (isBlank(cart)) { void remove("draft", key).catch(() => {}); return; }
    const timer = setTimeout(() => void write("draft", key, cart).catch(() => {}), 300);
    return () => clearTimeout(timer);
  }, [cart, key]);

  return (
    <Context value={{
      cart,
      change: (patch) => setCart((now) => ({ ...now, ...(typeof patch === "function" ? patch(now) : patch) })),
      clear: () => setCart(emptyCart(newClientId())),
    }}>{children}</Context>
  );
}
