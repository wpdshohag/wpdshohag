import { Suspense } from "react";
import { NewTransfer } from "@/components/transfers";
import { Loading } from "@/components/ui";

export default function NewTransferPage() {
  return <Suspense fallback={<Loading />}><NewTransfer /></Suspense>;
}
