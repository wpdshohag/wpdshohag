import { Suspense } from "react";
import { PartyView } from "@/components/party";
import { Loading } from "@/components/ui";

export default function CustomerPage() {
  return <Suspense fallback={<Loading />}><PartyView kind="customer" /></Suspense>;
}
