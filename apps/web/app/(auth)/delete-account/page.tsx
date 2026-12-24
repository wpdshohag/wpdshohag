import type { Metadata } from "next";
import { DeleteAccount } from "@/components/delete-account";

export const metadata: Metadata = { title: "Khatapati: অ্যাকাউন্ট মুছুন (Delete account)", description: "Khatapati অ্যাকাউন্ট ও তার সব তথ্য মোছার অনুরোধ। Ask to delete your Khatapati account and its data.", robots: { index: true } };

export default function DeleteAccountPage() {
  return <DeleteAccount />;
}
