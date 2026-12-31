import { AnekBangla_400Regular } from "@expo-google-fonts/anek-bangla/400Regular";
import { AnekBangla_500Medium } from "@expo-google-fonts/anek-bangla/500Medium";
import { AnekBangla_600SemiBold } from "@expo-google-fonts/anek-bangla/600SemiBold";
import { AnekBangla_700Bold } from "@expo-google-fonts/anek-bangla/700Bold";
import { createBottomTabNavigator } from "@react-navigation/bottom-tabs";
import { DefaultTheme, NavigationContainer } from "@react-navigation/native";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useFonts } from "expo-font";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import * as SystemUI from "expo-system-ui";
import BookUser from "lucide-react-native/icons/book-user";
import House from "lucide-react-native/icons/house";
import Menu from "lucide-react-native/icons/menu";
import PackageIcon from "lucide-react-native/icons/package";
import ShoppingBasket from "lucide-react-native/icons/shopping-basket";
import { useCallback, useEffect, useSyncExternalStore } from "react";
import { Pressable, View } from "react-native";
import { SafeAreaInsetsContext, SafeAreaProvider, useSafeAreaInsets } from "react-native-safe-area-context";
import type { StringKey } from "@web/strings";
import { ApiError, hasToken, watchToken } from "./api";
import { I18nProvider, useI18n } from "./i18n";
import { useGo, type Screens, type Tabs } from "./nav";
import { AuthFlow, DeleteAccountScreen, FirstPasswordScreen, GoogleScreen, InvitationScreen, PasswordScreen, SetupScreen } from "./screens/auth";
import { BillScreen } from "./screens/bill";
import { BakiScreen, CollectScreen, CustomerFormScreen, CustomerScreen, RemindScreen } from "./screens/customers";
import { HomeScreen } from "./screens/home";
import { MoreScreen, useNewer } from "./screens/more";
import { DoneScreen, PayScreen, PickCustomerScreen } from "./screens/pay";
import { CountScreen, ProductFormScreen, ProductScreen, ProductsScreen } from "./screens/products";
import { CancelSaleScreen, ReturnScreen, SaleScreen, SalesScreen, WaitingScreen } from "./screens/sales";
import { ProfileScreen } from "./screens/profile";
import { SellScreen } from "./screens/sell";
import { SessionProvider, useMe, useOfflineKeeper, useOnline, useQueue, useSession } from "./session";
import { ThemeProvider, fonts, useTheme } from "./theme";
import { TillProvider } from "./till-cart";
import { LoadError, Loading, ToastProvider, Txt, useToast } from "./ui";

void SplashScreen.preventAutoHideAsync().catch(() => {});

/** Whether there is internet is learned from the answers themselves, so no request waits for the phone's opinion. */
const client = new QueryClient({ defaultOptions: { queries: { networkMode: "always", staleTime: 15_000, retry: (count, error) => count < 1 && !(error instanceof ApiError) } } });

export function App() {
  const [loaded, failed] = useFonts({ AnekBangla_400Regular, AnekBangla_500Medium, AnekBangla_600SemiBold, AnekBangla_700Bold });
  const ready = loaded || !!failed;
  useEffect(() => { if (ready) void SplashScreen.hideAsync().catch(() => {}); }, [ready]);
  if (!ready) return null;
  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <I18nProvider>
          <QueryClientProvider client={client}>
            <ToastProvider><Gate /></ToastProvider>
          </QueryClientProvider>
        </I18nProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}

/** Decides what this phone may open. The server checks every request again. */
function Gate() {
  const { c, isDark } = useTheme();
  const signedIn = useSyncExternalStore(watchToken, hasToken);
  useEffect(() => { void SystemUI.setBackgroundColorAsync(c.page).catch(() => {}); }, [c.page]);
  return <View style={{ flex: 1, backgroundColor: c.page }}><StatusBar style={isDark ? "light" : "dark"} />{signedIn ? <SignedIn /> : <AuthFlow />}</View>;
}

function SignedIn() {
  const me = useMe();
  if (!me.data) return <View style={{ flex: 1, justifyContent: "center" }}>{me.error ? <LoadError error={me.error} retry={() => me.refetch()} /> : <Loading />}</View>;
  if (me.data.must_change_password) return <FirstPasswordScreen />;
  if (me.data.invitations.length > 0) return <InvitationScreen key={me.data.invitations[0].shop_id} me={me.data} />;
  if (me.data.shops.length === 0) return <SetupScreen me={me.data} />;
  return <SessionProvider key={me.data.id} me={me.data}><Shop /></SessionProvider>;
}

const Stack = createNativeStackNavigator<Screens>();
const Tab = createBottomTabNavigator<Tabs>();

function Shop() {
  const { t } = useI18n();
  const { c, isDark } = useTheme();
  const { place } = useSession();
  const toast = useToast();
  useOfflineKeeper(useCallback((count: number) => toast(t("offline.synced", { count })), [toast, t]));
  const title = (key: StringKey) => ({ title: t(key) });
  return (
    <TillProvider key={`${place.shopId}:${place.branchId}`}>
      <NavigationContainer theme={{ ...DefaultTheme, dark: isDark, colors: { primary: c.brandInk, background: c.page, card: c.sheet, text: c.ink, border: c.line, notification: c.brand } }}>
        <Stack.Navigator screenOptions={{ headerTitleStyle: { fontFamily: fonts.bold, fontSize: 20 }, headerTintColor: c.ink, headerShadowVisible: false, headerStyle: { backgroundColor: c.page }, animation: "slide_from_right" }}>
          <Stack.Screen name="Main" component={Main} options={{ headerShown: false }} />
          <Stack.Screen name="Bill" component={BillScreen} options={title("pos.cart")} />
          <Stack.Screen name="Pay" component={PayScreen} options={title("pos.pay")} />
          <Stack.Screen name="Done" component={DoneScreen} options={{ title: "", headerBackVisible: false, animation: "fade" }} />
          <Stack.Screen name="PickCustomer" component={PickCustomerScreen} options={title("pos.customer.pick")} />
          <Stack.Screen name="Sales" component={SalesScreen} options={title("nav.sales")} />
          <Stack.Screen name="Sale" component={SaleScreen} options={title("receipt.number")} />
          <Stack.Screen name="Return" component={ReturnScreen} options={title("return.start")} />
          <Stack.Screen name="CancelSale" component={CancelSaleScreen} options={title("sales.reverse")} />
          <Stack.Screen name="Waiting" component={WaitingScreen} options={title("offline.title")} />
          <Stack.Screen name="Customer" component={CustomerScreen} />
          <Stack.Screen name="CustomerForm" component={CustomerFormScreen} options={({ route }) => title(route.params?.party ? "customer.edit" : "customer.add")} />
          <Stack.Screen name="Collect" component={CollectScreen} options={title("customer.collect")} />
          <Stack.Screen name="Remind" component={RemindScreen} options={title("customer.remind")} />
          <Stack.Screen name="Product" component={ProductScreen} options={title("nav.products.short")} />
          <Stack.Screen name="ProductForm" component={ProductFormScreen} options={({ route }) => title(route.params?.product ? "product.edit" : "product.add")} />
          <Stack.Screen name="Count" component={CountScreen} options={title("product.count")} />
          <Stack.Screen name="Profile" component={ProfileScreen} options={title("profile.title")} />
          <Stack.Screen name="Password" component={PasswordScreen} options={title("password.change")} />
          <Stack.Screen name="Google" component={GoogleScreen} options={title("google.title")} />
          <Stack.Screen name="DeleteAccount" component={DeleteAccountScreen} options={title("delete.title")} />
        </Stack.Navigator>
      </NavigationContainer>
    </TillProvider>
  );
}

function Main() {
  const { t } = useI18n();
  const { c } = useTheme();
  const { can } = useSession();
  const newer = useNewer();
  const insets = useSafeAreaInsets();
  const notice = useNotice();
  return (
    <View style={{ flex: 1 }}>
      {notice && <NoticeBar {...notice} />}
      {/* The line takes the place under the clock, so the screens below it need no space there. */}
      <SafeAreaInsetsContext.Provider value={notice ? { ...insets, top: 0 } : insets}>
        <Tab.Navigator screenOptions={{
          headerShown: false, tabBarActiveTintColor: c.brandInk, tabBarInactiveTintColor: c.ink3, tabBarLabelStyle: { fontFamily: fonts.semibold, fontSize: 13, lineHeight: 20 }, tabBarHideOnKeyboard: true, tabBarLabelPosition: "below-icon",
          tabBarStyle: { backgroundColor: c.sheet, borderTopWidth: 0, elevation: 16, shadowColor: "#000", shadowOpacity: 0.07, shadowRadius: 14, height: 68 + insets.bottom, paddingTop: 7 }, tabBarAllowFontScaling: false,
          tabBarButton: ({ ref: _, href: __, ...props }) => <Pressable {...props} android_ripple={{ color: c.ripple, borderless: true, radius: 44 }} />,
        }}>
          <Tab.Screen name="Home" component={HomeScreen} options={{ tabBarButtonTestID: "tab-Home", title: t("nav.home.short"), tabBarIcon: ({ color }) => <House size={23} color={color} /> }} />
          {can("collect_due") && <Tab.Screen name="Baki" component={BakiScreen} options={{ tabBarButtonTestID: "tab-Baki", title: t("nav.customers.short"), tabBarIcon: ({ color }) => <BookUser size={23} color={color} /> }} />}
          {can("sell") && <Tab.Screen name="Sell" component={SellScreen} options={{ tabBarButtonTestID: "tab-Sell", title: t("nav.pos.short"), tabBarIcon: () => <View style={{ backgroundColor: c.brand, borderRadius: 30, borderWidth: 5, borderColor: c.sheet, width: 60, height: 60, marginTop: -32, alignItems: "center", justifyContent: "center" }}><ShoppingBasket size={24} color={c.onBrand} /></View> }} />}
          <Tab.Screen name="Products" component={ProductsScreen} options={{ tabBarButtonTestID: "tab-Products", title: t("nav.products.short"), tabBarIcon: ({ color }) => <PackageIcon size={23} color={color} /> }} />
          <Tab.Screen name="More" component={MoreScreen} options={{ tabBarButtonTestID: "tab-More", title: t("nav.more"), tabBarBadge: newer ? "" : undefined, tabBarBadgeStyle: { backgroundColor: c.brand, minWidth: 10, maxHeight: 10 }, tabBarIcon: ({ color }) => <Menu size={23} color={color} /> }} />
        </Tab.Navigator>
      </SafeAreaInsetsContext.Provider>
    </View>
  );
}

type Notice = { text: string; bad: boolean };
/** What to say when the internet is gone, or when a sale on this phone needs attention. */
function useNotice(): Notice | null {
  const { t } = useI18n();
  const { me } = useSession();
  const online = useOnline();
  const mine = useQueue().filter((sale) => sale.userId === me.id);
  const pending = mine.filter((sale) => sale.state === "pending").length;
  const failed = mine.filter((sale) => sale.state === "failed").length;
  if (failed) return { bad: true, text: t("offline.failed", { count: failed }) };
  if (online && !pending) return null;
  return { bad: false, text: [!online && t("offline.banner.plain"), pending > 0 && t("offline.waiting", { count: pending })].filter(Boolean).join(" ") };
}

function NoticeBar({ text, bad }: Notice) {
  const { c } = useTheme();
  const { can } = useSession();
  const go = useGo();
  const insets = useSafeAreaInsets();
  return (
    <Pressable accessibilityRole="button" disabled={!can("sell")} onPress={() => go.navigate("Waiting")} style={{ paddingTop: insets.top, backgroundColor: bad ? c.khataSoft : c.amberSoft }}>
      <Txt size="small" w="medium" tone={bad ? "khata" : "amber"} numberOfLines={1} style={{ textAlign: "center", paddingVertical: 6, paddingHorizontal: 12 }}>{text}</Txt>
    </Pressable>
  );
}
