"use client";

import { useRouter } from "next/navigation";
import { NoticeList } from "@/components/notices";

/** The same list as under the bell, for old links and bookmarks. */
export default function NoticesPage() {
  const router = useRouter();
  return <div className="panel mt-4 max-w-2xl"><NoticeList onLeave={() => router.push("/")} /></div>;
}
