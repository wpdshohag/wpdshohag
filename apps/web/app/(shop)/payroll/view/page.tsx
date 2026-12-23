import { Suspense } from "react";
import { WorkerView } from "@/components/payroll";
import { Loading } from "@/components/ui";

export default function WorkerPage() {
  return <Suspense fallback={<Loading />}><WorkerView /></Suspense>;
}
