import { Suspense } from "react";
import { QuoteList } from "@/components/quotes";
import { Loading } from "@/components/ui";

export default function QuotesPage() {
  return <Suspense fallback={<Loading />}><QuoteList /></Suspense>;
}
