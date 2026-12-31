import { useQuery } from "@tanstack/react-query";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import { launchImageLibraryAsync } from "expo-image-picker";
import { Image, View } from "react-native";
import { ApiError } from "./api";
import { loadLogo } from "./logo-copy";
import { useSession } from "./session";
import { useTheme } from "./theme";
import { Avatar } from "./ui";

/** The open shop's own logo as a data address. Nothing while it loads, or when the shop has none. */
export function useShopLogo(): string | null {
  const id = useSession().shop.logo ?? null;
  return useQuery({ queryKey: ["logo", id], enabled: id !== null, staleTime: Infinity, retry: false, queryFn: () => loadLogo(id!) }).data ?? null;
}

/** The shop's logo, or its first letter while it has none. A logo stands on white, as on paper. */
export function ShopFace({ size }: { size: number }) {
  const { shop } = useSession();
  const { c } = useTheme();
  const image = useShopLogo();
  if (!image) return <Avatar name={shop.name} size={size} />;
  return (
    <View importantForAccessibility="no-hide-descendants" style={{ width: size, height: size, borderRadius: size * 0.28, overflow: "hidden", backgroundColor: "#fff", borderWidth: 1, borderColor: c.line, padding: size * 0.05 }}>
      <Image source={{ uri: image }} resizeMode="contain" fadeDuration={0} style={{ flex: 1 }} />
    </View>
  );
}

const SIDE = 512;
const MOST_BYTES = 300 * 1024;
/** Opens Android's own picture chooser, which needs no permission and hands over only the chosen picture. Null when nothing was chosen. */
export async function pickLogo(): Promise<string | null> {
  const chosen = await launchImageLibraryAsync({ mediaTypes: "images", quality: 1 });
  const picture = chosen.canceled ? null : chosen.assets[0];
  if (!picture) return null;
  try {
    // Only a logo with a see-through ground needs PNG. A photo is far smaller as JPEG. Drawing it anew also leaves out where it was taken.
    const clear = /png|webp/.test(picture.mimeType ?? "");
    const format = clear ? SaveFormat.PNG : SaveFormat.JPEG;
    for (const side of [SIDE, SIDE / 2]) {
      const work = ImageManipulator.manipulate(picture.uri);
      if (Math.max(picture.width, picture.height) > side) work.resize(picture.width >= picture.height ? { width: side } : { height: side });
      const { base64 } = await (await work.renderAsync()).saveAsync({ base64: true, format, compress: 0.88 });
      // Android breaks the text into lines.
      const image = base64?.replace(/\s/g, "") ?? "";
      if (image && image.length * 0.75 <= MOST_BYTES) return image;
    }
  } catch { /* A picture that cannot be read ends below. */ }
  throw new ApiError(0, "logo_unreadable", "The picture could not be read");
}
