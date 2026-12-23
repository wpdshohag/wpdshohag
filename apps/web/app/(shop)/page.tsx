import { landingMetadata } from "@/components/landing/metadata";
import { Today } from "@/components/today";

export const metadata = landingMetadata("/");

/** Visitors see the front page here instead: see HomeGate. */
export default function HomePage() {
  return <Today />;
}
