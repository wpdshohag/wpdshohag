import { Suspense } from "react";
import { QuoteView } from "@/components/quotes";
import { Loading } from "@/components/ui";

export default function QuotePage() {
  return <Suspense fallback={<Loading />}><QuoteView /></Suspense>;
}
