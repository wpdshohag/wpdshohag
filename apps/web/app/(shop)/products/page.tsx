import { Suspense } from "react";
import { Products } from "@/components/products";
import { Loading } from "@/components/ui";

export default function ProductsPage() {
  return <Suspense fallback={<Loading />}><Products /></Suspense>;
}
