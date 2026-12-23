"use client";

import { useRouter } from "next/navigation";
import { NoticeList } from "@/components/notices";

/** The same list as under the bell, for old links and bookmarks. */
export default function NoticesPage() {
  const router = useRouter();
  return <div className="mx-auto max-w-2xl border-line bg-sheet sm:my-6 sm:rounded-md sm:border"><NoticeList onLeave={() => router.push("/")} /></div>;
}
