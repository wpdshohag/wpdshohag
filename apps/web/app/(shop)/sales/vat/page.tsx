import { Suspense } from "react";
import { VatInvoice } from "@/components/vat-invoice";
import { Loading } from "@/components/ui";

export default function VatInvoicePage() {
  return <Suspense fallback={<Loading />}><VatInvoice /></Suspense>;
}
