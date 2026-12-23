import { Suspense } from "react";
import { Receipt } from "@/components/receipt";
import { Loading } from "@/components/ui";

export default function SalePage() {
  return <Suspense fallback={<Loading />}><Receipt /></Suspense>;
}
