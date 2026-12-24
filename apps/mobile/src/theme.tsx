import { createContext, useContext, useState, type ReactNode } from "react";
import { useColorScheme } from "react-native";
import { prefer, preference } from "./disk";

/** The colours of apps/web/app/globals.css. Orange is the brand, green is money in, khata red is money owed. */
const light = {
  page: "#f4f5f6", sheet: "#ffffff", sunk: "#ebedef", line: "#dde0e3", lineStrong: "#b5babf", ink: "#17191c", ink2: "#4c5157", ink3: "#636970",
  brand: "#f0600e", brandInk: "#a84000", brandSoft: "#ffeadd", onBrand: "#17191c", green: "#0b6343", greenSoft: "#e3f0e9",
  khata: "#b4123b", khataSoft: "#fce8ec", amber: "#6f5600", amberSoft: "#faf0bd", ripple: "#17191c1a",
};
const dark: typeof light = {
  page: "#121315", sheet: "#1a1c1f", sunk: "#24272a", line: "#303438", lineStrong: "#565c62", ink: "#eceef0", ink2: "#b5babf", ink3: "#949aa0",
  brand: "#ff7a2e", brandInk: "#ff9a5c", brandSoft: "#3a2314", onBrand: "#17191c", green: "#4fbf90", greenSoft: "#18352a",
  khata: "#ff8a9d", khataSoft: "#40191f", amber: "#e0c04f", amberSoft: "#332c10", ripple: "#eceef026",
};
export type Colours = typeof light;
export type ThemeChoice = "light" | "dark" | "phone";

type Theme = { c: Colours; isDark: boolean; choice: ThemeChoice; choose: (choice: ThemeChoice) => void };
const Context = createContext<Theme | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const phone = useColorScheme();
  const [choice, setChoice] = useState<ThemeChoice>(() => (preference("theme") as ThemeChoice | null) ?? "light");
  const isDark = choice === "phone" ? phone === "dark" : choice === "dark";
  return <Context value={{ c: isDark ? dark : light, isDark, choice, choose: (next) => { prefer("theme", next); setChoice(next); } }}>{children}</Context>;
}

export function useTheme() {
  const theme = useContext(Context);
  if (!theme) throw new Error("useTheme needs ThemeProvider");
  return theme;
}

/** Android picks a weight of an added font by its family name. */
export const fonts = { regular: "AnekBangla_400Regular", medium: "AnekBangla_500Medium", semibold: "AnekBangla_600SemiBold", bold: "AnekBangla_700Bold" } as const;
export type Weight = keyof typeof fonts;
