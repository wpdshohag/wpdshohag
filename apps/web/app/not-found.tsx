"use client";

import Link from "next/link";
import { Wordmark } from "@/components/logo";
import { buttonClass } from "@/components/ui";
import { useI18n } from "@/lib/i18n";

export default function NotFound() {
  const { t } = useI18n();
  return (
    <main className="mx-auto max-w-md px-5 pt-20">
      <Wordmark />
      <h1 className="mt-10 mb-5 text-2xl font-bold">{t("error.not_found")}</h1>
      <Link href="/" className={buttonClass("primary")}>{t("nav.home")}</Link>
    </main>
  );
}
