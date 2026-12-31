import { useNavigation, type NavigatorScreenParams } from "@react-navigation/native";
import type { NativeStackNavigationProp, NativeStackScreenProps } from "@react-navigation/native-stack";
import type { Party, Product, Sale } from "@web/api";

export type Tabs = { Home: undefined; Baki: { filter?: "promised" } | undefined; Sell: undefined; Products: { filter?: "low" } | undefined; More: undefined };
export type Screens = {
  Main: NavigatorScreenParams<Tabs> | undefined;
  Bill: undefined; Pay: undefined; Done: { sale: Sale }; PickCustomer: undefined;
  Sales: { status?: "review" } | undefined; Sale: { id: string }; Return: { sale: Sale }; CancelSale: { id: string }; Waiting: undefined;
  Customer: { id: string; name: string }; CustomerForm: { party?: Party; name?: string; forBill?: boolean } | undefined; Collect: { party: Party }; Remind: { party: Party };
  Product: { product: Product }; ProductForm: { product?: Product } | undefined; Count: { product: Product };
  Profile: undefined; Password: undefined; Google: undefined; DeleteAccount: undefined;
};
export type Go = NativeStackNavigationProp<Screens>;
export const useGo = () => useNavigation<Go>();
export type Props<Name extends keyof Screens> = NativeStackScreenProps<Screens, Name>;
