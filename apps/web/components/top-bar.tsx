"use client";

import clsx from "clsx";
import { useQuery } from "@tanstack/react-query";
import { Search } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useDeferredValue, useId, useState, type KeyboardEvent, type ReactNode } from "react";
import { useI18n } from "@/lib/i18n";
import { isZero } from "@/lib/money";
import { tillCustomers } from "@/lib/offline/till";
import { isTab, usePhone } from "@/lib/phone-page";
import { useSession } from "@/lib/session";
import { GetAppButton, useGetApp } from "./get-app";
import { BackButton } from "./phone-frame";
import { ThemeButton } from "./theme-button";
import { inputClass } from "./ui";

/**
 * On every page: find a customer on the left, notices and the theme on the right. On a phone, a page below a tab shows
 * the way back and its own name there instead, the search opens from its icon, and the notices wait on the tabs.
 * The offer of the app stands on every page of a computer and on a phone's first page.
 */
export function TopBar({ children, titleRef }: { children: ReactNode; titleRef: (slot: HTMLElement | null) => void }) {
  const { can } = useSession();
  const { t } = useI18n();
  const path = usePathname();
  const phone = usePhone();
  const below = phone && !isTab(path);
  const app = useGetApp();
  // Moving to another page closes the search.
  const [searchingOn, setSearchingOn] = useState<string | null>(null);
  const searching = below && searchingOn === path;
  return (
    <div className={clsx("under-awning no-print z-20 px-3 pt-2 pb-5 lg:sticky lg:top-0 lg:px-8 lg:pt-3 lg:pb-7", path === "/pos" ? "relative" : "sticky top-0")}>
    <div className="glass relative flex h-13 items-center justify-between gap-1 rounded-lg pr-1 pl-1.5 [&_input]:min-h-10">
      {below && !searching && <><BackButton /><div ref={titleRef} className="min-w-0 flex-1" /></>}
      {below && !searching && can("collect_due") && (
        <button type="button" aria-label={t("customer.search")} onClick={() => setSearchingOn(path)} className="grid size-11 shrink-0 place-items-center rounded-md text-ink-2"><Search size={21} strokeWidth={1.9} aria-hidden /></button>
      )}
      {(!below || searching) && (can("collect_due") ? <CustomerSearch focus={searching} onLeave={() => setSearchingOn(null)} /> : <span />)}
      <div className="flex shrink-0 items-center">{app.offered && (!phone || path === "/") && <GetAppButton link={app.link} className="mx-1 lg:mr-2" />}{!below && children}<ThemeButton /></div>
      {app.sheet}
    </div>
    </div>
  );
}

const SHOWN = 7;

function CustomerSearch({ focus, onLeave }: { focus: boolean; onLeave: () => void }) {
  const { t, money, errorText } = useI18n();
  const { place } = useSession();
  const router = useRouter();
  const listId = useId();
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState(false);
  const [marked, setMarked] = useState(0);
  const query = useDeferredValue(search.trim());
  const list = useQuery({ queryKey: ["customer", "pick", query], queryFn: () => tillCustomers(place, query), enabled: query !== "", placeholderData: (previous) => previous });
  // Someone added by a sale that is still waiting on this device has no page yet.
  const found = (list.data?.data ?? []).filter((customer) => !customer.draft).slice(0, SHOWN);
  const showing = open && query !== "" && (!!list.data || !!list.error);
  // Enter must never open a customer from the list of an earlier word.
  const settled = !list.isPlaceholderData && query === search.trim();

  const go = (id: string) => {
    setSearch("");
    setOpen(false);
    (document.activeElement as HTMLElement | null)?.blur();
    onLeave();
    router.push(`/customers/view?id=${id}`);
  };
  const press = (event: KeyboardEvent) => {
    // A Bangla keyboard uses Enter and the arrows to choose a word.
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Escape") { setOpen(false); return; }
    if (!showing || found.length === 0) return;
    if (event.key === "Enter") {
      event.preventDefault();
      if (settled) go(found[Math.min(marked, found.length - 1)].id);
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setMarked((at) => (at + (event.key === "ArrowDown" ? 1 : found.length - 1)) % found.length);
    }
  };

  return (
    <div className="min-w-0 flex-1 sm:relative sm:max-w-sm">
      <div className="relative">
        <Search size={18} strokeWidth={2} aria-hidden className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink-3" />
        <input type="text" role="combobox" enterKeyHint="search" autoComplete="off" aria-label={t("customer.search")} placeholder={t("customer.search")}
          aria-expanded={showing} aria-controls={listId} aria-autocomplete="list" aria-activedescendant={showing && found.length > 0 ? `${listId}-${marked}` : undefined}
          value={search} onChange={(e) => { setSearch(e.target.value); setMarked(0); setOpen(true); }} onFocus={() => setOpen(true)} onBlur={() => { setOpen(false); if (search === "") onLeave(); }} autoFocus={focus} onKeyDown={press}
          className={clsx(inputClass, "pl-10")} />
      </div>
      {showing && (
        // Pressing on the list must not take the focus away, or the list would close before the click.
        <div onMouseDown={(e) => e.preventDefault()} className="absolute inset-x-0 top-full max-h-[60dvh] overflow-y-auto mt-2 rounded-md border border-line bg-sheet shadow-lg">
          {found.length === 0 && <p role="status" className="px-4 py-4 text-ink-2">{list.error ? errorText(list.error) : t("common.nothing")}</p>}
          <ul id={listId} role="listbox" aria-label={t("customer.search")} className="divide-y divide-line">
            {found.map((customer, i) => (
              <li key={customer.id} id={`${listId}-${i}`} role="option" aria-selected={i === marked} onMouseMove={() => setMarked(i)} onClick={() => go(customer.id)}
                className={clsx("flex min-h-14 cursor-pointer items-center justify-between gap-3 px-4 py-1.5", i === marked && "bg-sunk")}>
                <span className="min-w-0"><span className="block truncate font-medium">{customer.name}</span><span className="num text-sm text-ink-2">{customer.phone ?? customer.address}</span></span>
                {!isZero(customer.balance) && (
                  <span className={clsx("text-right font-semibold", customer.balance.startsWith("-") ? "text-green" : "text-khata")}>
                    <span className="num">{money(customer.balance.replace("-", ""))}</span>
                    {customer.balance.startsWith("-") && <span className="block text-sm font-normal text-ink-2">{t("party.balance.advance")}</span>}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
