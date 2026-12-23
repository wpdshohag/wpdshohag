import { Suspense } from "react";
import { Deliveries } from "@/components/deliveries";
import { Loading } from "@/components/ui";

export default function DeliveriesPage() {
  return <Suspense fallback={<Loading />}><Deliveries /></Suspense>;
}
