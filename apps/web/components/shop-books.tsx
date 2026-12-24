"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { api, ApiError, download, rememberShop } from "@/lib/api";
import { readBackupHead, type BackupHead } from "@/lib/backup";
import { useI18n } from "@/lib/i18n";
import { useQueue } from "@/lib/offline/hooks";
import { useSession } from "@/lib/session";
import { PasswordField } from "./password";
import { useToast } from "./providers";
import { Button, Dialog, ErrorNote } from "./ui";

type Books = { id: string; name: string; archived_at: string; sales: number; products: number; customers: number; first_sale_at: string | null; last_sale_at: string | null };
type Step = { kind: "reset" } | { kind: "restore"; file: File; head?: BackupHead } | { kind: "open"; books: Books };

/** Taking the whole shop home, bringing it back, and starting again. Nothing here erases a record. */
export function ShopBooks() {
  const { t, fullDay, time } = useI18n();
  const [step, setStep] = useState<Step | null>(null);
  const save = useMutation({ mutationFn: () => download("shop/backup") });
  const pick = useMutation({
    mutationFn: async (file: File) => {
      const head = await readBackupHead(file);
      if (head === null) throw new ApiError(422, "backup_unreadable", "");
      setStep({ kind: "restore", file, head });
    },
  });
  const old = useQuery({ queryKey: ["books"], queryFn: () => api<{ data: Books[] }>("GET", "shop/books").then((r) => r.data) });

  return (
    <div className="divide-y divide-line [&>*]:py-5 [&>*:first-child]:pt-0 [&>*:last-child]:pb-0">
      <Part title={t("books.backup")} lead={t("books.backup.lead")}>
        <ErrorNote error={save.error} />
        <Button look="primary" disabled={save.isPending} onClick={() => save.mutate()}>{t(save.isPending ? "books.backup.busy" : "books.backup.do")}</Button>
      </Part>
      <Part title={t("books.restore")} lead={t("books.restore.lead")}>
        <ErrorNote error={pick.error} />
        <label className="inline-flex min-h-11 cursor-pointer items-center rounded-md border border-line-strong bg-sheet px-4 font-medium hover:bg-sunk has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-brand">
          {t("books.restore.pick")}
          <input type="file" className="sr-only" onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ""; if (file) pick.mutate(file); }} />
        </label>
      </Part>
      <Part title={t("books.reset")} lead={t("books.reset.lead")}>
        <Button className="text-khata" onClick={() => setStep({ kind: "reset" })}>{t("books.reset.do")}</Button>
      </Part>
      {old.error && <ErrorNote error={old.error} />}
      {!!old.data?.length && (
        <Part title={t("books.old")} lead={t("books.old.lead")}>
          <ul className="divide-y divide-line border-y border-line">
            {old.data.map((books) => (
              <li key={books.id} className="flex items-center justify-between gap-4 py-3">
                <div className="min-w-0">
                  <p className="font-medium">{books.first_sale_at && books.last_sale_at ? t("books.period", { from: fullDay(books.first_sale_at), to: fullDay(books.last_sale_at) }) : t("home.none_today")}</p>
                  <p className="text-ink-2">{t("books.counts", { products: books.products, customers: books.customers, sales: books.sales })}</p>
                  <p className="text-sm text-ink-2">{t("books.closed", { when: `${fullDay(books.archived_at)}, ${time(books.archived_at)}` })}</p>
                </div>
                <Button onClick={() => setStep({ kind: "open", books })}>{t("books.open")}</Button>
              </li>
            ))}
          </ul>
        </Part>
      )}
      {step && <Confirm step={step} onClose={() => setStep(null)} />}
    </div>
  );
}

function Part({ title, lead, children }: { title: string; lead: string; children: ReactNode }) {
  return <div><h3 className="font-semibold">{title}</h3><p className="mt-0.5 mb-3 text-ink-2">{lead}</p><div className="space-y-3">{children}</div></div>;
}

function Confirm({ step, onClose }: { step: Step; onClose: () => void }) {
  const { t, fullDay, time } = useI18n();
  const { me, switchShop } = useSession();
  const client = useQueryClient();
  const router = useRouter();
  const toast = useToast();
  const [password, setPassword] = useState("");
  const unsent = useQueue().filter((sale) => sale.state !== "synced" && sale.userId === me.id).length;
  const backup = useMutation({ mutationFn: () => download("shop/backup") });

  const change = useMutation({
    mutationFn: () => {
      const send = (path: string, body: unknown) => api<{ data: { id: string } }>("POST", path, body, { timeout: 300_000 });
      if (step.kind === "reset") return send("shop/reset", { password });
      if (step.kind === "open") return send(`shop/books/${step.books.id}/open`, { password });
      const form = new FormData();
      form.set("password", password);
      form.set("file", step.file);
      return send("shop/restore", form);
    },
    onSuccess: async ({ data }) => {
      rememberShop(data.id);
      await client.refetchQueries({ queryKey: ["me"] });
      switchShop(data.id);
      toast(t(`books.${step.kind}.done`));
      router.push("/");
    },
  });
  const name = step.kind === "restore" ? step.head?.shop.name : null;

  return (
    <Dialog title={t(`books.${step.kind}.title`)} onClose={() => { if (!change.isPending) onClose(); }}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); change.mutate(); }}>
        {step.kind === "restore" && (
          <div className="border-y border-line py-3">
            <p className="font-medium">{name ?? step.file.name}</p>
            {step.head && <p className="text-ink-2">{t("books.counts", step.head.counts)}</p>}
            {step.head && <p className="text-sm text-ink-2">{t("books.made", { when: `${fullDay(step.head.made_at)}, ${time(step.head.made_at)}` })}</p>}
          </div>
        )}
        <p>{t(`books.${step.kind}.what`)}</p>
        <p className="text-ink-2">{t("books.safe")}</p>
        {step.kind === "reset" && <button type="button" disabled={backup.isPending} className="min-h-11 font-medium text-brand-ink underline underline-offset-4 disabled:opacity-50" onClick={() => backup.mutate()}>{t(backup.isPending ? "books.backup.busy" : "books.backup.first")}</button>}
        <ErrorNote error={backup.error} />
        {unsent > 0 ? (
          <p className="rounded-md bg-amber-soft px-3 py-2 font-medium text-amber">{t("books.unsent", { count: unsent })} <Link href="/waiting" className="underline underline-offset-4">{t("home.view_all")}</Link></p>
        ) : (
          <>
            <PasswordField label={t("books.password")} autoComplete="current-password" value={password} onChange={setPassword} />
            <ErrorNote error={change.error} />
            <Button type="submit" look={step.kind === "reset" ? "danger" : "primary"} disabled={!password || change.isPending} className="w-full">{t(change.isPending ? "books.busy" : `books.${step.kind}.confirm`)}</Button>
          </>
        )}
      </form>
    </Dialog>
  );
}
