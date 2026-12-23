import { Suspense } from "react";
import { Challan } from "@/components/deliveries";
import { Loading } from "@/components/ui";

export default function ChallanPage() {
  return <Suspense fallback={<Loading />}><Challan /></Suspense>;
}
