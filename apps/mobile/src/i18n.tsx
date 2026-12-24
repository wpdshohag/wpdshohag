import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import type { Language } from "@web/words";
import { prefer, preference } from "./disk";
import { build } from "./format";
import { own, type OwnKey } from "./strings";

type I18n = ReturnType<typeof build> & { setLanguage: (language: Language) => void; o: (key: OwnKey) => string };
const Context = createContext<I18n | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [language, setLanguage] = useState<Language>(() => (preference("language") === "en" ? "en" : "bn"));
  const value = useMemo(() => ({
    ...build(language),
    /** Sentences that only this app needs. */
    o: (key: OwnKey) => own[key][language === "bn" ? 0 : 1],
    setLanguage: (next: Language) => { prefer("language", next); setLanguage(next); },
  }), [language]);
  return <Context value={value}>{children}</Context>;
}

export function useI18n() {
  const value = useContext(Context);
  if (!value) throw new Error("useI18n needs I18nProvider");
  return value;
}
