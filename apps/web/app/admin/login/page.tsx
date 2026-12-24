"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Logo } from "@/components/logo";
import { PasswordField } from "@/components/password";
import { Button, ErrorNote, TextField } from "@/components/ui";
import { useWords, type Admin } from "@/lib/admin";
import { api } from "@/lib/api";
import { useSave } from "@/lib/session";

export default function AdminLogin() {
  const { w } = useWords();
  const router = useRouter();
  const client = useQueryClient();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const login = useSave(() => api<{ data: Admin }>("POST", "admin/login", { email, password }), {
    onSuccess: ({ data }) => { client.clear(); client.setQueryData(["admin", "me"], data); router.replace("/admin"); },
  });
  return (
    <main className="mx-auto grid min-h-dvh max-w-sm content-center px-5 py-10">
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); login.mutate(); }}>
        <Logo size={36} />
        <div><h1 className="text-3xl font-bold">{w("Khatapati পরিচালনা", "Khatapati admin")}</h1><p className="text-ink-2">{w("এটি দোকানের জন্য নয়, আমাদের নিজেদের জন্য।", "For our own staff, not for shops.")}</p></div>
        <TextField type="email" autoComplete="username" required label={w("ইমেইল", "Email")} value={email} onChange={setEmail} />
        <PasswordField autoComplete="current-password" value={password} onChange={setPassword} />
        <ErrorNote error={login.error} />
        <Button type="submit" look="primary" className="w-full text-lg" busy={login.isPending}>{w("সাইন ইন", "Sign in")}</Button>
      </form>
    </main>
  );
}
