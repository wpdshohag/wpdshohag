import { Landing } from "@/components/landing/landing";
import { landingMetadata } from "@/components/landing/metadata";

export const metadata = landingMetadata("/");

/** The front page at an address of its own, for someone who is signed in and would get their shop at "/". */
export default function WelcomePage() {
  return <Landing />;
}
