import { Suspense } from "react";
import { Payroll } from "@/components/payroll";
import { Loading } from "@/components/ui";

export default function PayrollPage() {
  return <Suspense fallback={<Loading />}><Payroll /></Suspense>;
}
