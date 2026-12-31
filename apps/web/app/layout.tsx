import type { Metadata, Viewport } from "next";
import { Providers } from "@/components/providers";
import { fontVariables } from "./fonts";
import { startupImages } from "@/lib/startup-images";
import "./globals.css";

export const metadata: Metadata = {
  title: "Khatapati",
  description: "দোকানের বিক্রি, স্টক, বাকি আর লাভের হিসাব এক জায়গায়।",
  icons: { icon: "/app/icon.svg", apple: "/app/icon-apple.png" },
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "Khatapati", startupImage: startupImages },
  // An iPhone shows the opening picture only when it finds its own older name for this.
  other: { "apple-mobile-web-app-capable": "yes" },
  robots: { index: false },
};
export const viewport: Viewport = { themeColor: "#f0600e", viewportFit: "cover", interactiveWidget: "resizes-content" };

// Runs before the first paint, so a dark theme, an English page or the visitors' front page never flashes.
const boot = `try{var d=document.documentElement;if(localStorage.getItem("dokanos.theme")==="dark")d.dataset.theme="dark";if(navigator.deviceMemory<=2)d.dataset.plain="";if(localStorage.getItem("dokanos.language")==="en")d.lang="en";if(localStorage.getItem("dokanos.shop")||matchMedia("(display-mode: standalone)").matches)d.dataset.member=""}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="bn" className={fontVariables} suppressHydrationWarning>
      <body>
        <script dangerouslySetInnerHTML={{ __html: boot }} />
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
