"use client";

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { api, type Branch } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useSave, useSession } from "@/lib/session";
import { useToast } from "./providers";
import { Button, Choice, Dialog, ErrorNote, Loading, LoadError, Tag, TextField, useFieldError } from "./ui";

/** Changes the open branch. Goods, cash and new sales belong to it. */
export function BranchSwitch({ className }: { className?: string }) {
  const { t } = useI18n();
  const { branch, branches, switchBranch } = useSession();
  if (!branch) return null;
  return (
    <select aria-label={t("branch.open")} value={branch.id} onChange={(e) => switchBranch(e.target.value)} className={`min-h-11 w-full rounded-md border border-line-strong bg-sheet px-3 font-medium ${className ?? ""}`}>
      {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
    </select>
  );
}

export type Scope = "here" | "all";
/** This branch alone, or all of them together. */
export function ScopeChoice({ value, onChange }: { value: Scope; onChange: (scope: Scope) => void }) {
  const { t } = useI18n();
  const { branch } = useSession();
  if (!branch) return null;
  return <Choice hideLabel label={t("branch.scope")} value={value} onChange={onChange} options={[{ value: "here", label: branch.name }, { value: "all", label: t("branch.all") }]} />;
}

type Details = Branch & { phone: string | null; address: string | null; is_main: boolean; is_active: boolean };

const useBranchDetails = () => useQuery({ queryKey: ["branches"], queryFn: () => api<{ data: Details[] }>("GET", "branches").then((r) => r.data) });

/** Where goods or cash can go from here. An employee of one branch finds only that one in the session, so this asks the server. */
export function useOtherBranches(): Branch[] {
  const { shop, branch } = useSession();
  const here = branch?.id ?? shop.branches?.[0]?.id;
  return useBranchDetails().data?.filter((b) => b.is_active && b.id !== here) ?? [];
}

export function BranchList() {
  const { t } = useI18n();
  const [open, setOpen] = useState<Details | "new" | null>(null);
  const list = useBranchDetails();
  if (list.error) return <LoadError error={list.error} retry={() => list.refetch()} />;
  if (!list.data) return <Loading rows={2} />;
  return (
    <>
      <p className="mb-3 text-ink-2">{t("branch.lead")}</p>
      <ul className="mb-4 divide-y divide-line border-y border-line">
        {list.data.map((branch) => (
          <li key={branch.id} className="flex min-h-14 items-center gap-3 py-2">
            <span className="min-w-0 flex-1"><span className="font-medium">{branch.name}</span>{branch.address && <span className="block text-sm text-ink-2">{branch.address}</span>}</span>
            {branch.is_main && <Tag>{t("branch.main")}</Tag>}
            {!branch.is_active && <Tag>{t("branch.closed")}</Tag>}
            <Button look="quiet" aria-label={`${t("common.edit")}: ${branch.name}`} onClick={() => setOpen(branch)}>{t("common.edit")}</Button>
          </li>
        ))}
      </ul>
      <Button onClick={() => setOpen("new")}>{t("branch.add")}</Button>
      {open && <BranchForm branch={open === "new" ? null : open} onClose={() => setOpen(null)} />}
    </>
  );
}

function BranchForm({ branch, onClose }: { branch: Details | null; onClose: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const [form, setForm] = useState({ name: branch?.name ?? "", phone: branch?.phone ?? "", address: branch?.address ?? "" });
  const set = (field: keyof typeof form) => (value: string) => setForm((f) => ({ ...f, [field]: value }));
  const save = useSave((change: object) => api(branch ? "PATCH" : "POST", branch ? `branches/${branch.id}` : "branches", change), { onSuccess: () => { toast(t("common.saved")); onClose(); } });
  const error = useFieldError(save.error);
  return (
    <Dialog title={branch?.name ?? t("branch.add")} onClose={onClose}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate({ name: form.name.trim(), phone: form.phone.trim() || null, address: form.address.trim() || null }); }}>
        <TextField autoFocus required label={t("branch.name")} placeholder={t("branch.name.example")} value={form.name} onChange={set("name")} maxLength={80} error={error("name")} />
        <TextField optional label={t("common.address")} hint={t("branch.address.hint")} value={form.address} onChange={set("address")} maxLength={255} />
        <TextField optional type="tel" label={t("common.phone")} value={form.phone} onChange={set("phone")} error={error("phone")} />
        <ErrorNote error={save.error} />
        <Button type="submit" look="primary" className="w-full" busy={save.isPending} disabled={!form.name.trim()}>{t("common.save")}</Button>
      </form>
      {branch && !branch.is_main && (
        <div className="mt-5 border-t border-line pt-4">
          <Button className={branch.is_active ? "text-khata" : undefined} disabled={save.isPending} onClick={() => save.mutate({ is_active: !branch.is_active })}>{t(branch.is_active ? "branch.close" : "branch.reopen")}</Button>
          {branch.is_active && <p className="mt-2 text-sm text-ink-2">{t("branch.close.hint")}</p>}
        </div>
      )}
    </Dialog>
  );
}
