import { Suspense } from "react";
import { TransferView } from "@/components/transfers";
import { Loading } from "@/components/ui";

export default function TransferPage() {
  return <Suspense fallback={<Loading />}><TransferView /></Suspense>;
}
