import { Suspense } from "react";
import { PurchaseView } from "@/components/purchase-view";
import { Loading } from "@/components/ui";

export default function PurchasePage() {
  return <Suspense fallback={<Loading />}><PurchaseView /></Suspense>;
}
