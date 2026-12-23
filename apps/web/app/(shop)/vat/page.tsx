import { Suspense } from "react";
import { VatForms } from "@/components/vat-forms";
import { Loading } from "@/components/ui";

export default function VatPage() {
  return <Suspense fallback={<Loading />}><VatForms /></Suspense>;
}
