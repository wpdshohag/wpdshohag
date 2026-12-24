"use client";

import { useOffers } from "./landing/prices";

/** Staff set these in the platform panel, so the policy never shows an old number. */
export function PrivacyContact({ language }: { language: "bn" | "en" }) {
  const { support_phone: phone, support_email: email } = useOffers().data ?? {};
  const [mail, call] = language === "bn" ? ["ইমেইল", "ফোন"] : ["Email", "Phone"];
  const link = "font-medium text-brand-ink underline underline-offset-4";
  return (
    <>
      {email && <p>{mail}: <a className={link} href={`mailto:${email}`}>{email}</a></p>}
      {phone && <p>{call}: <a className={`num ${link}`} href={`tel:${phone}`}>{phone}</a></p>}
    </>
  );
}
