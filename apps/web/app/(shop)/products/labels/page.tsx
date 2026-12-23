import { Suspense } from "react";
import { Labels } from "@/components/labels";
import { Loading } from "@/components/ui";

export default function LabelsPage() {
  return <Suspense fallback={<Loading />}><Labels /></Suspense>;
}
