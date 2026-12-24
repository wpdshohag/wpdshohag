import { createContext, useContext, useState, type ReactNode } from "react";
import { useColorScheme } from "react-native";
import { prefer, preference } from "./disk";

/** Orange is the brand, green is money in, khata red is money owed. The same meanings as on the website, on warmer greys. */
const light = {
  page: "#f5f3f0", sheet: "#ffffff", sunk: "#e9e5e0", line: "#eeebe7", lineStrong: "#d3cec8", ink: "#1b1816", ink2: "#5a544e", ink3: "#746d66",
  brand: "#f0600e", brandInk: "#a84000", brandSoft: "#ffeee3", onBrand: "#1b1816", green: "#0b6343", greenSoft: "#e2f2ea",
  khata: "#b4123b", khataSoft: "#fdeaee", amber: "#6f5600", amberSoft: "#fbf2c9", ripple: "#1b181614",
  // The one dark panel that carries the figure a page is about.
  hero: "#221d19", onHero: "#ffffff", onHero2: "#c4bab0", heroLine: "#ffffff1f", heroGreen: "#6fe0b0", heroRed: "#ff9aac",
};
const dark: typeof light = {
  page: "#110f0e", sheet: "#1c1a18", sunk: "#2a2724", line: "#2b2825", lineStrong: "#4b4641", ink: "#f2efec", ink2: "#bdb6af", ink3: "#9c958e",
  brand: "#ff7a2e", brandInk: "#ff9a5c", brandSoft: "#3a2314", onBrand: "#1b1816", green: "#4fbf90", greenSoft: "#18352a",
  khata: "#ff8a9d", khataSoft: "#40191f", amber: "#e0c04f", amberSoft: "#332c10", ripple: "#f2efec1f",
  hero: "#2a2420", onHero: "#ffffff", onHero2: "#c4bab0", heroLine: "#ffffff1f", heroGreen: "#6fe0b0", heroRed: "#ff9aac",
};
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
