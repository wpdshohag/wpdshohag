"use client";

import { Moon, Sun } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { setTheme, useTheme } from "@/lib/theme";

export function ThemeButton() {
  const { t } = useI18n();
  const dark = useTheme() === "dark";
  const label = t(dark ? "theme.to_light" : "theme.to_dark");
  const Icon = dark ? Sun : Moon;
  return (
    <button type="button" aria-label={label} title={label} onClick={() => setTheme(dark ? "light" : "dark")} className="grid size-11 place-items-center rounded-md text-ink-2 hover:bg-sunk hover:text-ink">
      <Icon size={21} strokeWidth={1.9} aria-hidden />
    </button>
  );
}
