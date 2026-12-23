import { Suspense } from "react";
import { AssistantView } from "@/components/assistant";
import { Loading } from "@/components/ui";

export default function AssistantPage() {
  return <Suspense fallback={<Loading />}><AssistantView /></Suspense>;
}
