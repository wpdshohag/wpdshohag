import { requireOptionalNativeModule } from "expo";
import { randomUUID } from "expo-crypto";
import { View } from "react-native";
import Svg, { Path } from "react-native-svg";
import { ApiError } from "./api";
import { useI18n } from "./i18n";
import { useAppInfo, useSave } from "./session";
import { useTheme } from "./theme";
import { Button, ErrorNote, Txt } from "./ui";

export type GoogleAnswer = { credential: string; nonce: string };
/** A Google account that nobody has here yet. A mobile number comes next. */
export type NewGoogle = GoogleAnswer & { name: string };

const native = requireOptionalNativeModule<{ signIn: (clientId: string, nonce: string) => Promise<string | null> }>("GoogleSignIn");
/** Off until the platform has set it up. */
export function useGoogleClient() {
  const google = useAppInfo().data?.google;
  return native && google?.android ? google.client_id : null;
}

const G = () => (
  <Svg width={22} height={22} viewBox="0 0 48 48">
    <Path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
    <Path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
    <Path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
    <Path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
  </Svg>
);

/** Asks Google who this is and hands the answer to the server through `send`. */
export function GoogleButton<Result>({ divided, send, onDone, onNew }: { divided?: boolean; send: (answer: GoogleAnswer) => Promise<Result>; onDone: (result: Result) => unknown; onNew?: (person: NewGoogle) => void }) {
  const { t } = useI18n();
  const { c } = useTheme();
  const client = useGoogleClient();
  const enter = useSave(async () => {
    const nonce = randomUUID();
    const credential = await native!.signIn(client!, nonce).catch(() => { throw new ApiError(0, "google_failed", "Google sign-in failed"); });
    if (credential === null) return null;
    try {
      return { result: await send({ credential, nonce }) };
    } catch (error) {
      if (!onNew || !(error instanceof ApiError) || error.code !== "google_new") throw error;
      onNew({ credential, nonce, name: error.details.name ?? "" });
      return null;
    }
  }, { onSuccess: async (answer) => { if (answer) await onDone(answer.result); } });
  if (!client) return null;
  const line = <View style={{ flex: 1, height: 1, backgroundColor: c.line }} />;
  return (
    <View style={{ gap: 14 }}>
      {divided && <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>{line}<Txt tone="ink2">{t("google.or")}</Txt>{line}</View>}
      <Button large testID="google" icon={<G />} label={t("google.continue")} busy={enter.isPending} onPress={() => enter.mutate()} />
      <ErrorNote error={enter.error} />
    </View>
  );
}
