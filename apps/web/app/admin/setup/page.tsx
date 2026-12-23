"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Logo } from "@/components/logo";
import { PasswordField } from "@/components/password";
import { Button, ErrorNote, TextField, useFieldError } from "@/components/ui";
import { useWords, type Admin } from "@/lib/admin";
import { api } from "@/lib/api";
import { useSave } from "@/lib/session";

/** Opened with the one-time link that the server keeps in a private file. */
export default function AdminSetup() {
  const { w } = useWords();
  const router = useRouter();
  const client = useQueryClient();
  const [form, setForm] = useState({ name: "", email: "", password: "" });
  const set = (name: keyof typeof form) => (value: string) => setForm((f) => ({ ...f, [name]: value }));
  const save = useSave(() => api<{ data: Admin }>("POST", "admin/setup", { ...form, code: location.hash.slice(1) || "-" }), {
    onSuccess: ({ data }) => { client.clear(); client.setQueryData(["admin", "me"], data); router.replace("/admin/settings"); },
  });
  const error = useFieldError(save.error);
  return (
    <main className="mx-auto grid min-h-dvh max-w-sm content-center px-5 py-10">
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <Logo size={36} />
        <div><h1 className="text-3xl font-bold">{w("পরিচালকের অ্যাকাউন্ট", "Admin account")}</h1><p className="text-ink-2">{w("এই অ্যাকাউন্ট দিয়ে সব দোকান, প্ল্যান আর SMS দেখবেন। লিংকটি একবারই কাজ করে।", "This account manages shops, plans and SMS. The link works once.")}</p></div>
        <TextField required autoComplete="name" maxLength={120} label={w("নাম", "Name")} value={form.name} onChange={set("name")} error={error("name")} />
        <TextField required type="email" autoComplete="username" label={w("ইমেইল", "Email")} value={form.email} onChange={set("email")} error={error("email")} />
        <PasswordField autoComplete="new-password" hint={w("কমপক্ষে ১২ অক্ষর", "At least 12 characters")} value={form.password} onChange={set("password")} error={error("password") && w("কমপক্ষে ১২ অক্ষর", "At least 12 characters")} />
        <ErrorNote error={save.error} />
        <Button type="submit" look="primary" className="w-full text-lg" busy={save.isPending}>{w("অ্যাকাউন্ট খুলুন", "Create account")}</Button>
      </form>
    </main>
  );
}
