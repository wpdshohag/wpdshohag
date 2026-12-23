import { Suspense } from "react";
import { PartyView } from "@/components/party";
import { Loading } from "@/components/ui";

export default function SupplierPage() {
  return <Suspense fallback={<Loading />}><PartyView kind="supplier" /></Suspense>;
}
