import { Image, useWindowDimensions, View } from "react-native";
import Svg, { Circle, Path, Rect } from "react-native-svg";
import light from "../assets/logo.png";
import dark from "../assets/logo-dark.png";
import { useTheme } from "./theme";

/** The name with its mark and line, as the brand draws it. */
export function Logo({ width }: { width: number }) {
  const { isDark } = useTheme();
  return <Image accessibilityRole="image" accessibilityLabel="Khatapati" source={isDark ? dark : light} resizeMode="contain" fadeDuration={0} style={{ width, height: width * 0.233 }} />;
}

const stripes = [["#ff7a00", "#ff5f00"], ["#ffa929", "#ff8a00"], ["#ff6600", "#e04a00"]] as const;
const order = [0, 1, 2, 1, 0, 1, 2, 1, 0];
/** The shop awning of the logo, across the top of the screen. */
export function Awning({ height }: { height: number }) {
  const { width } = useWindowDimensions();
  const step = width / order.length;
  // The cloth is wider at the hem than at the wall.
  const wall = (i: number) => (i === 0 ? 0 : i === order.length ? width : width / 2 + (i * step - width / 2) * 0.72);
  return (
    <View importantForAccessibility="no-hide-descendants">
      <Svg width={width} height={height + step / 2}>
        {order.map((colour, i) => <Path key={i} d={`M${wall(i)} 0H${wall(i + 1) + 0.4}L${(i + 1) * step + 0.4} ${height - 18}H${i * step}Z`} fill={stripes[colour][0]} />)}
        {order.map((colour, i) => <Rect key={i} x={i * step} y={height - 18} width={step + 0.4} height={18.5} fill={stripes[colour][1]} />)}
        {order.map((colour, i) => <Circle key={i} cx={(i + 0.5) * step} cy={height} r={step / 2} fill={stripes[colour][1]} />)}
      </Svg>
    </View>
  );
}
