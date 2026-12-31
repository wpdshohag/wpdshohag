import { CameraView, useCameraPermissions, type BarcodeType } from "expo-camera";
import * as Haptics from "expo-haptics";
import Flashlight from "lucide-react-native/icons/flashlight";
import ScanBarcode from "lucide-react-native/icons/scan-barcode";
import X from "lucide-react-native/icons/x";
import { useEffect, useRef, useState } from "react";
import { Linking, Modal, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useI18n } from "./i18n";
import { radius, useTheme } from "./theme";
import { Button, IconButton, Txt } from "./ui";

const TYPES: BarcodeType[] = ["ean13", "ean8", "upc_a", "upc_e", "code128", "code39", "code93", "itf14", "codabar", "qr"];

/** The phone's camera as a barcode reader. It stays open for the next product, and `message` says what the last code was. */
export function Scanner({ onCode, onClose, message }: { onCode: (code: string) => void; onClose: () => void; message?: string }) {
  const { t, o } = useI18n();
  const insets = useSafeAreaInsets();
  const [permission, request] = useCameraPermissions();
  const [light, setLight] = useState(false);
  const last = useRef({ code: "", at: 0 });
  useEffect(() => { if (permission && !permission.granted && permission.canAskAgain) void request(); }, [permission, request]);

  const read = (code: string) => {
    // The camera sees the same label many times a second. It counts again only after it was away for a moment.
    const now = Date.now();
    const same = code === last.current.code && now - last.current.at < 1500;
    last.current = { code, at: now };
    if (same || !code) return;
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    onCode(code);
  };
  return (
    <Modal statusBarTranslucent navigationBarTranslucent animationType="fade" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: "#000" }}>
        {permission?.granted ? (
          <>
            <CameraView style={{ flex: 1 }} facing="back" enableTorch={light} barcodeScannerSettings={{ barcodeTypes: TYPES }} onBarcodeScanned={({ data }) => read(data.trim())} />
            <View pointerEvents="none" style={{ position: "absolute", top: 0, bottom: 0, left: 0, right: 0, alignItems: "center", justifyContent: "center", gap: 16 }}>
              <View style={{ width: "82%", maxWidth: 420, height: 170, borderWidth: 3, borderColor: "#fff", borderRadius: 24 }} />
              <View style={{ backgroundColor: "#000b", borderRadius: 16, paddingHorizontal: 14, paddingVertical: 8, maxWidth: "88%" }}><Txt accessibilityLiveRegion="polite" w="medium" style={{ color: "#fff", textAlign: "center" }}>{message ?? o("scan.aim")}</Txt></View>
            </View>
          </>
        ) : permission && (
          <View style={{ flex: 1, justifyContent: "center", padding: 24, gap: 16 }}>
            <Txt size="large" w="medium" style={{ color: "#fff" }}>{o("scan.ask")}</Txt>
            <Button look="primary" label={o(permission.canAskAgain ? "scan.allow" : "scan.settings")} onPress={() => (permission.canAskAgain ? void request() : void Linking.openSettings())} />
          </View>
        )}
        <View style={{ position: "absolute", top: insets.top + 8, left: 12, right: 12, flexDirection: "row", justifyContent: "space-between" }}>
          <IconButton label={t("common.close")} onPress={onClose} style={{ backgroundColor: "#0009", borderRadius: 22 }}><X size={24} color="#fff" /></IconButton>
          {permission?.granted && <IconButton label={o("scan.light")} accessibilityState={{ checked: light }} onPress={() => setLight(!light)} style={{ backgroundColor: light ? "#fff" : "#0009", borderRadius: 22 }}><Flashlight size={22} color={light ? "#000" : "#fff"} /></IconButton>}
        </View>
      </View>
    </Modal>
  );
}

/** A square button beside a box, for a code that can also be typed. */
export function ScanButton({ onCode, message, stay }: { onCode: (code: string) => void; message?: string; stay?: boolean }) {
  const { t } = useI18n();
  const { c } = useTheme();
  const [open, setOpen] = useState(false);
  return (
    <>
      <IconButton label={t("pos.scan")} onPress={() => setOpen(true)} style={{ width: 54, height: 54, borderRadius: radius.md, borderWidth: 1.5, borderColor: c.lineStrong, backgroundColor: c.sheet }}><ScanBarcode size={24} color={c.ink} /></IconButton>
      {open && <Scanner message={message} onClose={() => setOpen(false)} onCode={(code) => { if (!stay) setOpen(false); onCode(code); }} />}
    </>
  );
}
