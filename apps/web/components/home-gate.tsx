"use client";

import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { useBelongs } from "@/lib/belongs";
import { useMe } from "@/lib/session";
import { Shell } from "./shell";

const Landing = dynamic(() => import("./landing/landing").then((module) => module.Landing));

/**
 * "/" is the front page for a visitor and the shop for its people. The built page holds the front page, so visitors
 * and search engines get it at once. A script in the root layout hides it before the first paint for everyone else.
 */
export function HomeGate({ children }: { children: ReactNode }) {
  const path = usePathname();
  const me = useMe();
  const known = useBelongs();
  if (path === "/" && !known && !me.data) return <div className="visitor-only"><Landing /></div>;
  return <Shell>{children}</Shell>;
}
