import X from "lucide-react-native/icons/x";
import type { ReactNode } from "react";
import { KeyboardAvoidingView, Modal, Pressable, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useI18n } from "./i18n";
import { useTheme } from "./theme";
import { IconButton, Txt } from "./ui";

/** A short task over the page it belongs to. The back button and a tap beside it close it. */
export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const { c } = useTheme();
  const { t } = useI18n();
  const insets = useSafeAreaInsets();
  return (
    <Modal transparent statusBarTranslucent navigationBarTranslucent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1, justifyContent: "flex-end" }}>
        <Pressable accessibilityLabel={t("common.close")} onPress={onClose} style={{ position: "absolute", top: 0, bottom: 0, left: 0, right: 0, backgroundColor: "#0f111473" }} />
        <View accessibilityViewIsModal style={{ backgroundColor: c.sheet, borderTopLeftRadius: 12, borderTopRightRadius: 12, maxHeight: "86%" }}>
          <View style={{ flexDirection: "row", alignItems: "center", paddingLeft: 16, paddingRight: 6, minHeight: 56, borderBottomWidth: 1, borderColor: c.line }}>
            <Txt accessibilityRole="header" size="large" w="semibold" style={{ flex: 1 }}>{title}</Txt>
            <IconButton label={t("common.close")} onPress={onClose}><X size={22} color={c.ink2} /></IconButton>
          </View>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 16, gap: 16 }}>{children}</ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
