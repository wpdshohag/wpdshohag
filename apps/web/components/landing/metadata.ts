import type { Metadata } from "next";

const site = process.env.NEXT_PUBLIC_SITE_URL ?? "https://khatapati.floeb.com";
const title = "Khatapati: দোকানের বিক্রি, বাকি, স্টক আর লাভের হিসাব";
const description = "একটা বিক্রি লিখলেই ক্যাশ, বাকি খাতা, স্টক আর লাভ মিলে যায়। ইন্টারনেট না থাকলেও বিক্রি চলে। বাংলাদেশের দোকানের জন্য বানানো, শুরু ফ্রি।";

/** Shop screens stay out of search engines. Only the front page is meant to be found. */
export const landingMetadata = (canonical: string): Metadata => ({
  metadataBase: new URL(site),
  title, description,
  alternates: { canonical },
  robots: { index: true, follow: true },
  openGraph: { title, description, url: canonical, siteName: "Khatapati", locale: "bn_BD", type: "website", images: [{ url: "/app/landing/share.png", width: 1200, height: 630, alt: "Khatapati" }] },
  twitter: { card: "summary_large_image" },
});
