"use client";

import clsx from "clsx";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useToast } from "@/components/providers";
import { Button, Choice, Dialog, ErrorNote, Loading, LoadError, PageHead, Pager, SelectField, Tag, TextField, useFieldError } from "@/components/ui";
import { api, type Branch, type Page } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useSave, useSession } from "@/lib/session";
import { strings, type StringKey } from "@/lib/strings";

type Role = "manager" | "cashier" | "inventory_manager" | "accountant";
type Person = { id: string; name: string; phone: string; role: Role | "owner"; permissions: string[]; is_custom: boolean; is_active: boolean; is_invited: boolean; branch: Branch | null; can_reset_password: boolean };
type Team = { data: Person[]; meta: { roles: Record<Role, string[]> } };
const ROLES: Role[] = ["cashier", "manager", "inventory_manager", "accountant"];

export default function TeamPage() {
  const { t } = useI18n();
  const [tab, setTab] = useState<"people" | "activity">("people");
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState<Person | null>(null);
  const team = useQuery({ queryKey: ["employees"], queryFn: () => api<Team>("GET", "employees") });
  if (team.error) return <LoadError error={team.error} retry={() => team.refetch()} />;
  if (!team.data) return <Loading />;
  const { data: people, meta } = team.data;

  return (
    <>
      <PageHead title={t("nav.team")}><Button look="primary" onClick={() => setAdding(true)}>{t("team.add")}</Button></PageHead>
      <div className="space-y-3 px-4 pb-4 lg:px-8">
        <p className="max-w-prose text-ink-2">{t("team.lead")}</p>
        <Choice hideLabel label={t("common.show")} value={tab} onChange={setTab} options={[{ value: "people", label: t("team.people") }, { value: "activity", label: t("team.activity") }]} />
      </div>
      {tab === "activity" ? <Activity /> : (
        <ul className="divide-y divide-line border-y border-line bg-sheet">
          {people.map((person) => (
            <li key={person.id} className={clsx("relative flex min-h-16 items-center gap-4 px-4 py-2 lg:px-8", person.role !== "owner" && "hover:bg-sunk")}>
              <span className="min-w-0 flex-1">
                {person.role === "owner" ? <span className="block truncate text-lg leading-snug font-medium">{person.name}</span>
                  : <button type="button" className="block max-w-full truncate text-left text-lg leading-snug font-medium after:absolute after:inset-0" onClick={() => setOpen(person)}>{person.name}</button>}
                <span className="num text-ink-2">{person.phone}{person.branch && `, ${person.branch.name}`}</span>
              </span>
              {!person.is_active ? <Tag>{t("team.inactive")}</Tag> : person.is_invited && <Tag tone="amber">{t("team.invited")}</Tag>}
              <span className={clsx("text-right", !person.is_active && "text-ink-3")}>{t(`role.${person.role}`)}</span>
            </li>
          ))}
        </ul>
      )}
      {adding && <AddForm usual={meta.roles} onClose={() => setAdding(false)} />}
      {open && <PersonForm person={open} usual={meta.roles} onClose={() => setOpen(null)} />}
    </>
  );
}

function Access({ role, setRole, custom, setCustom, usual }: { role: Role; setRole: (role: Role) => void; custom: string[] | null; setCustom: (list: string[] | null) => void; usual: Record<Role, string[]> }) {
  const { t } = useI18n();
  // A manager can do most things, but only an accountant pays wages.
  const every = [...new Set([...usual.manager, ...ROLES.flatMap((r) => usual[r])])];
  const list = custom ?? usual[role];
  return (
    <>
      <Choice label={t("team.role")} value={role} onChange={(next) => { setRole(next); setCustom(null); }} options={ROLES.map((value) => ({ value, label: t(`role.${value}`) }))} />
      <Choice label={t("team.permissions")} value={custom ? "custom" : "usual"} onChange={(v) => setCustom(v === "custom" ? usual[role] : null)} options={[{ value: "usual", label: t("team.permissions.usual") }, { value: "custom", label: t("team.permissions.custom") }]} />
      <ul className="grid gap-x-6 border-y border-line py-1 sm:grid-cols-2">
        {every.map((permission) => (
          <li key={permission}>
            <label className={clsx("flex min-h-10 items-center gap-2.5", custom && "cursor-pointer", !list.includes(permission) && "text-ink-3")}>
              <input type="checkbox" className="size-5 shrink-0 accent-brand" disabled={!custom} checked={list.includes(permission)}
                onChange={(e) => setCustom(e.target.checked ? [...list, permission] : list.filter((p) => p !== permission))} />
              {t(`can.${permission}` as StringKey)}
            </label>
          </li>
        ))}
      </ul>
    </>
  );
}

/** Where they work. In every branch, or in one and then they see nothing of the others. */
function Place({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const { t } = useI18n();
  const { branches } = useSession();
  if (branches.length === 0) return null;
  return <SelectField label={t("team.branch")} hint={value ? t("team.branch.hint") : undefined} value={value} onChange={onChange}><option value="">{t("branch.all")}</option>{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</SelectField>;
}

function AddForm({ usual, onClose }: { usual: Record<Role, string[]>; onClose: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const [form, setForm] = useState({ name: "", phone: "", password: "" });
  const [role, setRole] = useState<Role>("cashier");
  const [custom, setCustom] = useState<string[] | null>(null);
  const { branch, branches } = useSession();
  const [place, setPlace] = useState(branch?.id ?? "");
  const [invited, setInvited] = useState(false);
  const set = (field: keyof typeof form) => (value: string) => setForm((f) => ({ ...f, [field]: value }));
  const save = useSave(() => api<{ data: Person }>("POST", "employees", { ...form, name: form.name.trim(), role, permissions: custom, ...(branches.length > 0 && { branch_id: place || null }) }), {
    onSuccess: ({ data }) => { if (data.is_invited) setInvited(true); else { toast(t("team.added")); onClose(); } },
  });
  const fieldError = useFieldError(save.error);
  if (invited) return <Dialog title={t("team.invited")} onClose={onClose}><p>{t("team.invite.note")}</p><Button data-focus look="primary" className="mt-5 w-full" onClick={onClose}>{t("common.close")}</Button></Dialog>;
  return (
    <Dialog title={t("team.add")} onClose={onClose}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <TextField autoFocus required label={t("common.name")} value={form.name} onChange={set("name")} maxLength={120} error={fieldError("name")} />
        <TextField required type="tel" label={t("common.phone")} hint={t("auth.phone.hint")} value={form.phone} onChange={set("phone")} error={fieldError("phone")} />
        {/* Shown as typed: the owner has to read it out to the employee. */}
        <TextField required autoComplete="off" label={t("team.password")} hint={`${t("auth.password.hint")}${t("sentence.end")} ${t("team.password.hint")}`} value={form.password} onChange={set("password")} error={fieldError("password")} />
        <Place value={place} onChange={setPlace} />
        <Access {...{ role, setRole, custom, setCustom, usual }} />
        <ErrorNote error={save.error} />
        <Button type="submit" look="primary" className="w-full" busy={save.isPending} disabled={!form.name.trim() || !form.phone || form.password.length < 8}>{t("team.add")}</Button>
      </form>
    </Dialog>
  );
}

function PersonForm({ person, usual, onClose }: { person: Person; usual: Record<Role, string[]>; onClose: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const [role, setRole] = useState<Role>(person.role as Role);
  const [custom, setCustom] = useState<string[] | null>(person.is_custom ? person.permissions : null);
  const { branches } = useSession();
  const [place, setPlace] = useState(person.branch?.id ?? "");
  const [password, setPassword] = useState<string | null>(null);
  const save = useSave((change: object) => api("PATCH", `employees/${person.id}`, change), { onSuccess: () => { toast(t("common.saved")); onClose(); } });
  const reset = useSave(() => api("POST", `employees/${person.id}/password`, { password }), { onSuccess: () => { toast(t("team.reset.done")); onClose(); } });
  return (
    <Dialog title={person.name} onClose={onClose}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate({ role, permissions: custom, ...(branches.length > 0 && { branch_id: place || null }) }); }}>
        <Place value={place} onChange={setPlace} />
        <Access {...{ role, setRole, custom, setCustom, usual }} />
        <ErrorNote error={save.error} />
        <Button type="submit" look="primary" className="w-full" busy={save.isPending}>{t("common.save")}</Button>
      </form>
      <div className="mt-6 space-y-3 border-t border-line pt-4">
        {password === null ? (
          <div className="flex flex-wrap gap-2">
            {person.can_reset_password && <Button onClick={() => setPassword("")}>{t("team.reset")}</Button>}
            <Button className={person.is_active ? "text-khata" : undefined} disabled={save.isPending} onClick={() => save.mutate({ is_active: !person.is_active })}>{t(person.is_active ? "team.stop" : "team.resume")}</Button>
          </div>
        ) : (
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); reset.mutate(); }}>
            <TextField autoFocus autoComplete="off" label={t("password.new")} hint={`${t("auth.password.hint")}${t("sentence.end")} ${t("team.password.hint")}`} value={password} onChange={setPassword} />
            <ErrorNote error={reset.error} />
            <Button type="submit" busy={reset.isPending} disabled={password.length < 8}>{t("team.reset")}</Button>
          </form>
        )}
      </div>
    </Dialog>
  );
}

type Log = { id: string; action: string; data: Record<string, unknown> | null; created_at: string; user: string | null };
function Activity() {
  const { t, money, day, time } = useI18n();
  const [page, setPage] = useState(1);
  const list = useQuery({ queryKey: ["activity", page], queryFn: () => api<Page<Log>>("GET", `activity?page=${page}`), placeholderData: (previous) => previous });
  if (list.error) return <LoadError error={list.error} retry={() => list.refetch()} />;
  if (!list.data) return <Loading />;
  const describe = ({ action, data }: Log) => {
    const key = `act.${action}` as StringKey;
    if (!(key in strings)) return action;
    if (action === "attendance.changed") {
      const mark = (value: unknown) => t(value ? (`time.${value}` as StringKey) : "time.erased");
      return t(key, { name: String(data?.name), day: day(String(data?.day)), from: mark(data?.from), to: mark(data?.to) });
    }
    return t(key, Object.fromEntries(Object.entries(data ?? {}).map(([name, value]) => [name, ["total", "expected", "counted", "amount"].includes(name) ? money(String(value)) : name === "kind" && `pay.${value}` in strings ? t(`pay.${value}` as StringKey) : String(value ?? "")])));
  };
  return (
    <>
      <ul className="divide-y divide-line border-y border-line bg-sheet">
        {list.data.data.length === 0 && <li className="px-4 py-6 text-ink-2 lg:px-8">{t("team.activity.empty")}</li>}
        {list.data.data.map((log) => (
          <li key={log.id} className="flex items-baseline gap-4 px-4 py-3 lg:px-8">
            <span className="min-w-0 flex-1"><span className="font-medium">{log.user}</span>: {describe(log)}{typeof log.data?.reason === "string" && <span className="block text-sm text-ink-2">{log.data.reason}</span>}</span>
            <span className="num text-right text-sm text-ink-2">{day(log.created_at)}<span className="block">{time(log.created_at)}</span></span>
          </li>
        ))}
      </ul>
      <Pager {...list.data.meta} onChange={setPage} />
    </>
  );
}
