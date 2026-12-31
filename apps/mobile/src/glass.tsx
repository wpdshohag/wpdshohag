import { BlurTargetView, BlurView } from "expo-blur";
import { totalMemory } from "expo-device";
import { createContext, useContext, useState, type ComponentRef, type ReactElement, type ReactNode, type RefObject } from "react";
import { Platform, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import { radius, useTheme } from "./theme";

export type Target = RefObject<ComponentRef<typeof View> | null>;
/**
 * Older Androids blur on the processor, and a phone with little memory has none to spare. Both get the same shapes without the blur,
 * as `data-plain` does on the website.
 */
const frosts = Platform.OS === "web" || (Platform.OS === "android" && Platform.Version >= 31 && (totalMemory ?? 0) > 3e9);

/**
 * Frosted glass, only for bars with something moving behind them. `target` is the `Behind` it blurs, which must not hold the glass itself.
 * `night` is dark glass in the light theme too, for a picture.
 */
export function Glass({ target, night, style, children }: { target: Target; night?: boolean; style?: StyleProp<ViewStyle>; children: ReactNode }) {
  const { c, isDark } = useTheme();
  const dim = isDark || night;
  const shape = { borderRadius: radius.lg, boxShadow: c.glassShadow };
  const edge = <View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderRadius: radius.lg, borderWidth: 1, borderColor: dim ? "#ffffff21" : c.glassEdge }]} />;
  return (
    <View style={[shape, !frosts && { backgroundColor: night ? "#222427" : c.glassSolid }, style]}>
      {frosts && <BlurView blurTarget={target} blurMethod="dimezisBlurViewSdk31Plus" tint={dim ? "systemThickMaterialDark" : "light"} intensity={82} blurReductionFactor={2} style={[StyleSheet.absoluteFill, { borderRadius: radius.lg, overflow: "hidden" }]} />}
      {frosts && !night && <View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderRadius: radius.lg, backgroundColor: c.glassSolid, opacity: 0.8 }]} />}
      {edge}
      {children}
    </View>
  );
}

/** Everything that a bar above it may blur. */
export function Behind({ target, children }: { target: Target; children: ReactNode }) {
  return <BlurTargetView ref={target} style={{ flex: 1 }}><Floor />{children}</BlurTargetView>;
}

/** Daylight on the floor of the shop: wide bands at one angle, drawn once. */
export function Floor() {
  const { c } = useTheme();
  const [{ width, height }, setSize] = useState({ width: 0, height: 0 });
  // One stretch of floor is 320 long. Along its line of light come: shade, a soft edge, light, a soft edge, shade.
  const count = Math.ceil((width + height * 0.25) / 320) || 1;
  const long = count * 320;
  const stops: ReactElement[] = Array.from({ length: count }, (_, i) => ([[0, 0], [144, 0], [154, 1], [272, 1], [282, 0]] as const).map(([at, lit]) => <Stop key={`${i}.${at}`} offset={(i * 320 + at) / long} stopColor={c.sun} stopOpacity={lit * c.sunlight} />)).flat();
  return (
    <View pointerEvents="none" onLayout={({ nativeEvent: { layout } }) => setSize({ width: layout.width, height: layout.height })} style={[StyleSheet.absoluteFill, { backgroundColor: c.page }]}>
      {width > 0 && (
        <Svg width={width} height={height}>
          <Defs><LinearGradient id="sun" gradientUnits="userSpaceOnUse" x1={0} y1={0} x2={long * 0.941} y2={long * 0.235}>{stops}</LinearGradient></Defs>
          <Rect width={width} height={height} fill="url(#sun)" />
        </Svg>
      )}
    </View>
  );
}

/** The page fades out under the phone's clock, and with `foot` under its buttons, so a scrolled list never runs into them. */
export function Shade({ height, foot }: { height: number; foot?: boolean }) {
  const { c } = useTheme();
  return (
    <View pointerEvents="none" style={{ position: "absolute", ...(foot ? { bottom: 0 } : { top: 0 }), left: 0, right: 0, height }}>
      <Svg width="100%" height={height}>
        <Defs><LinearGradient id={foot ? "foot" : "clock"} x1="0" y1={foot ? "1" : "0"} x2="0" y2={foot ? "0" : "1"}><Stop offset="0" stopColor={c.page} stopOpacity={0.97} /><Stop offset="0.85" stopColor={c.page} stopOpacity={0.95} /><Stop offset="1" stopColor={c.page} stopOpacity={0} /></LinearGradient></Defs>
        <Rect width="100%" height={height} fill={foot ? "url(#foot)" : "url(#clock)"} />
      </Svg>
    </View>
  );
}

/** How much of a screen's top and bottom its bars cover. What scrolls passes under them and ends clear of them. */
export type Edges = { top: number; bottom: number };
const Covered = createContext<Edges>({ top: 0, bottom: 0 });
export const EdgesProvider = Covered.Provider;
export const useEdges = () => useContext(Covered);
/** For a screen whose head stays in place: it starts below the bar, and nothing in it has to think of the bar again. */
export function BelowBar({ children }: { children: ReactNode }) {
  const { top, bottom } = useEdges();
  return <View style={{ flex: 1, paddingTop: top }}><Covered value={{ top: 0, bottom }}>{children}</Covered></View>;
}
