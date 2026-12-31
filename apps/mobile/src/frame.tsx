import type { BottomTabBarProps, BottomTabNavigationOptions } from "@react-navigation/bottom-tabs";
import type { ParamListBase, RouteProp } from "@react-navigation/native";
import type { NativeStackNavigationOptions, NativeStackNavigationProp } from "@react-navigation/native-stack";
import ArrowLeft from "lucide-react-native/icons/arrow-left";
import { createContext, useContext, useMemo, useRef, type ReactElement, type ReactNode, type RefObject } from "react";
import { Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Behind, EdgesProvider, Glass, Shade, type Target } from "./glass";
import { useI18n } from "./i18n";
import { fonts, useTheme } from "./theme";
import { IconButton, Txt, useKeyboardOpen } from "./ui";

const BAR = 54;
const TABS = 62;
const GAP = 12;

/** A page that opened over the tabs: its content, and above it a glass bar with the way back and the page's name. */
export function PageFrame({ options, navigation, children }: { options: NativeStackNavigationOptions; navigation: NativeStackNavigationProp<ParamListBase>; children: ReactElement }) {
  const { t } = useI18n();
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const target: Target = useRef(null);
  const bar = options.headerBackVisible !== false;
  return (
    <View style={{ flex: 1 }}>
      <EdgesProvider value={{ top: insets.top + 8 + (bar ? BAR + 14 : 0), bottom: insets.bottom + 24 }}><Behind target={target}>{children}</Behind></EdgesProvider>
      <Shade height={insets.top + (bar ? 8 + BAR / 2 : 10)} />
      {bar && (
        <Glass target={target} style={{ position: "absolute", top: insets.top + 8, left: GAP, right: GAP, height: BAR, flexDirection: "row", alignItems: "center", paddingLeft: 4, paddingRight: 18 }}>
          <IconButton label={t("common.back")} onPress={() => navigation.goBack()}><ArrowLeft size={22} color={c.ink} /></IconButton>
          <Txt accessibilityRole="header" size="large" w="bold" numberOfLines={1} style={{ flex: 1 }}>{options.title}</Txt>
          {options.headerRight?.({ canGoBack: true })}
        </Glass>
      )}
    </View>
  );
}

/** What stands behind each tab, so that the one bar can blur the open one. */
const Tabs = createContext<RefObject<Record<string, Target>> | null>(null);
export function TabTargets({ children }: { children: ReactNode }) {
  return <Tabs value={useRef<Record<string, Target>>({})}>{children}</Tabs>;
}

export function TabFrame({ route, children }: { route: RouteProp<ParamListBase>; options: BottomTabNavigationOptions; children: ReactElement }) {
  const insets = useSafeAreaInsets();
  const tabs = useContext(Tabs)!;
  const target: Target = useRef(null);
  tabs.current[route.key] = target;
  return (
    <View style={{ flex: 1 }}>
      <EdgesProvider value={{ top: 0, bottom: insets.bottom + 10 + TABS + 22 }}><Behind target={target}>{children}</Behind></EdgesProvider>
      {insets.top > 0 && <Shade height={insets.top + 6} />}
      {insets.bottom > 0 && <Shade foot height={insets.bottom + 10 + TABS / 2} />}
    </View>
  );
}

export function GlassTabs({ state, descriptors, navigation }: BottomTabBarProps) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const tabs = useContext(Tabs)!;
  const open = state.routes[state.index].key;
  // A new object for each tab, or the blur would not notice the change.
  const target = useMemo<Target>(() => ({ get current() { return tabs.current[open]?.current ?? null; } }), [tabs, open]);
  if (useKeyboardOpen()) return null;
  return (
    <Glass target={target} style={{ position: "absolute", left: GAP, right: GAP, bottom: insets.bottom + 10, height: TABS, flexDirection: "row", paddingHorizontal: 4 }}>
      {state.routes.map((route, index) => {
        const { options } = descriptors[route.key];
        const focused = index === state.index;
        const color = focused ? c.brandInk : c.ink2;
        const press = () => {
          const event = navigation.emit({ type: "tabPress", target: route.key, canPreventDefault: true });
          if (!focused && !event.defaultPrevented) navigation.navigate(route.name, route.params);
        };
        return (
          <Pressable key={route.key} testID={options.tabBarButtonTestID} accessibilityRole="tab" accessibilityLabel={options.title} accessibilityState={{ selected: focused }} android_ripple={{ color: c.ripple, borderless: true, radius: 40 }} onPress={press}
            style={{ flex: 1, alignItems: "center", justifyContent: "flex-end", paddingBottom: 7, gap: 1 }}>
            <View>
              {options.tabBarIcon?.({ focused, color, size: 22 })}
              {options.tabBarBadge !== undefined && <View style={{ position: "absolute", top: -2, right: -6, width: 10, height: 10, borderRadius: 5, backgroundColor: c.brand }} />}
            </View>
            <Txt allowFontScaling={false} numberOfLines={1} style={{ fontFamily: fonts[focused ? "semibold" : "medium"], fontSize: 13, lineHeight: 20, color }}>{options.title}</Txt>
          </Pressable>
        );
      })}
    </Glass>
  );
}
