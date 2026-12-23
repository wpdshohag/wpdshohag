import { Suspense } from "react";
import { PartyList } from "@/components/party";
import { Loading } from "@/components/ui";

export default function SuppliersPage() {
  return <Suspense fallback={<Loading />}><PartyList kind="supplier" /></Suspense>;
}
