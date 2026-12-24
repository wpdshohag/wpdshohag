import Svg, { Path } from "react-native-svg";
import { useTheme } from "./theme";

/** A khata page with its margin rule and one entry. */
export function Logo({ size = 28 }: { size?: number }) {
  const { c } = useTheme();
  return (
    <Svg width={size} height={size} viewBox="0 0 28 28">
      <Path d="M3 3h18.5L25 6.5V25H3z" fill={c.brand} />
      <Path d="M9 3v22" stroke="#fff" strokeWidth={1.5} />
      <Path d="M12.5 10H21M12.5 15H21M12.5 20h5" stroke="#fff" strokeWidth={2} />
    </Svg>
  );
}
