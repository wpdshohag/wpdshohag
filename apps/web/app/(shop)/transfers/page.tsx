import { Suspense } from "react";
import { TransferList } from "@/components/transfers";
import { Loading } from "@/components/ui";

export default function TransfersPage() {
  return <Suspense fallback={<Loading />}><TransferList /></Suspense>;
}
