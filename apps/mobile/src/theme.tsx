import { createContext, useContext, useState, type ReactNode } from "react";
import { useColorScheme } from "react-native";
import { prefer, preference } from "./disk";

/**
 * Orange is the brand, green is money in, khata red is money owed. The same values as in apps/web/app/globals.css, where the look
 * is explained: a quiet shop with daylight on its floor, see-through panels on it, and frosted glass only for the bars above them.
 */
const light = {
  page: "#e9ebed", sheet: "#ffffff", sunk: "#ebedef", line: "#dde0e3", lineStrong: "#b5babf", ink: "#17191c", ink2: "#4c5157", ink3: "#636970",
  brand: "#f0600e", brandInk: "#a84000", brandSoft: "#ffeadd", onBrand: "#17191c", green: "#0b6343", greenDeep: "#084a32", greenSoft: "#e3f0e9",
  khata: "#b4123b", khataSoft: "#fce8ec", amber: "#6f5600", amberSoft: "#faf0bd", ripple: "#17191c14",
  panel: "#ffffffcc", panelEdge: "#fffffff2", panelShadow: "0 0 0 1px rgba(23,25,28,0.05), 0 10px 24px -18px rgba(23,25,28,0.35)",
  glassSolid: "#f7f7f8", glassEdge: "#ffffffe6", glassShadow: "0 1px 1px rgba(23,25,28,0.05), 0 14px 32px -14px rgba(23,25,28,0.3)", sun: "#ffffff", sunlight: 0.55,
};
const dark: typeof light = {
  page: "#121315", sheet: "#1a1c1f", sunk: "#24272a", line: "#303438", lineStrong: "#565c62", ink: "#eceef0", ink2: "#b5babf", ink3: "#949aa0",
  brand: "#ff7a2e", brandInk: "#ff9a5c", brandSoft: "#3a2314", onBrand: "#17191c", green: "#4fbf90", greenDeep: "#79d3ad", greenSoft: "#18352a",
  khata: "#ff8a9d", khataSoft: "#40191f", amber: "#e0c04f", amberSoft: "#332c10", ripple: "#eceef01f",
  panel: "#222428c7", panelEdge: "#ffffff14", panelShadow: "0 10px 24px -18px rgba(0,0,0,0.8)",
  glassSolid: "#222427", glassEdge: "#ffffff21", glassShadow: "0 14px 32px -14px rgba(0,0,0,0.75)", sun: "#ffffff", sunlight: 0.022,
};
/** Corners: small marks, buttons and fields, panels and bars. */
export const radius = { sm: 6, md: 12, lg: 22 } as const;
/** Calm colours that only tell one name from the next. None is the green or red of money. */
export const tints = [["#c2540a", "#ffa066"], ["#2f62b5", "#8db6ff"], ["#7a47b0", "#c6a1f2"], ["#0c7188", "#6fcbe0"], ["#8a6100", "#e6bf57"], ["#5b5f8f", "#b0b4ea"]] as const;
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
