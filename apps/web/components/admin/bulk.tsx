"use client";

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useToast } from "@/components/providers";
import { Button, Dialog, ErrorNote, NumberField, ReasonDialog, SelectField, TextField } from "@/components/ui";
import { useWords, type AdminShop, type PlanName } from "@/lib/admin";
import { api } from "@/lib/api";
import { parseNumber } from "@/lib/money";
import { newClientId, useSave } from "@/lib/session";
import { strings, type StringKey } from "@/lib/strings";

/** The server takes no more in one go. */
export const MOST = 100;

type Change = { action: "days" | "block" | "unblock"; plan?: string | null; days?: number; reason?: string };
type Answer = { done: number; skipped: { id: string; name: string; code: string }[] };

/** One change for all chosen shops. Stays at the foot of the screen while any shop is chosen. */
export function BulkBar({ shops, onClear }: { shops: AdminShop[]; onClear: () => void }) {
  const { w, t, count } = useWords();
  const toast = useToast();
  const [dialog, setDialog] = useState<Change["action"] | null>(null);
  const [answer, setAnswer] = useState<Answer | null>(null);
  // One ID for each opened form, so a second try after a lost answer changes nothing twice.
  const [clientId, setClientId] = useState(newClientId);
  const save = useSave((change: Change) => api<{ data: Answer }>("POST", "admin/shops/bulk", { ...change, client_id: clientId, shops: shops.map((shop) => shop.id) }).then((r) => r.data), {
    onSuccess: (result) => {
      setDialog(null);
      if (result.skipped.length > 0) return setAnswer(result);
      toast(w(`${count(result.done)}টি দোকানে হয়েছে`, `Done for ${result.done} shops`));
      onClear();
    },
  });
  const open = (action: Change["action"]) => { save.reset(); setClientId(newClientId()); setDialog(action); };
  const close = () => setDialog(null);
  const blocked = shops.filter((shop) => shop.is_blocked).length;
  const number = count(shops.length);
  const names = shops.slice(0, 5).map((shop) => shop.name).join(", ") + (shops.length > 5 ? w(` ও আরও ${count(shops.length - 5)}টি`, ` and ${shops.length - 5} more`) : "");

  return (
    <>
      <div role="region" aria-label={w("বাছা দোকানের কাজ", "Selected shops")} className="sticky bottom-[calc(3.5rem+env(safe-area-inset-bottom))] z-20 mt-4 flex flex-wrap items-center gap-2 border-y border-line-strong bg-sheet px-4 py-2 shadow-lg lg:bottom-0 lg:px-8">
        <p className="mr-auto font-semibold" aria-live="polite">{w(`${number}টি দোকান বেছেছেন`, `${shops.length} shops selected`)}{shops.length >= MOST && <span className="block text-sm font-normal text-ink-2">{w(`একবারে ${count(MOST)}টির বেশি নয়`, `No more than ${MOST} at once`)}</span>}</p>
        <Button look="quiet" onClick={onClear}>{w("বাছাই বাদ দিন", "Clear")}</Button>
        <div className="flex flex-wrap gap-2 max-sm:w-full max-sm:[&>button]:flex-1">
          {blocked > 0 && <Button onClick={() => open("unblock")}>{w("আবার খুলে দিন", "Unblock")}</Button>}
          {blocked < shops.length && <Button className="text-khata" onClick={() => open("block")}>{w("দোকান বন্ধ করুন", "Block shops")}</Button>}
          <Button look="primary" onClick={() => open("days")}>{w("ফ্রি মেয়াদ যোগ করুন", "Give free days")}</Button>
        </div>
      </div>
      {dialog === "days" && <DaysForm names={names} number={shops.length} busy={save.isPending} error={save.error} onClose={close} onSave={save.mutate} />}
      {dialog === "block" && <ReasonDialog title={w(`${number}টি দোকান বন্ধ করবেন?`, `Block ${shops.length} shops?`)} body={w(`${names}। এসব দোকানের কেউ আর ঢুকতে পারবেন না। ডেটা মোছা হবে না, পরে আবার খুলে দেওয়া যাবে।`, `${names}. Nobody from these shops can enter any more. No data is deleted, and you can unblock them later.`)} label={w("কারণ", "Reason")} action={w("দোকান বন্ধ করুন", "Block shops")} busy={save.isPending} error={save.error} onClose={close} onConfirm={(reason) => save.mutate({ action: "block", reason })} />}
      {dialog === "unblock" && (
        <Dialog title={w("আবার খুলে দেবেন?", "Unblock?")} onClose={close}>
          <div className="space-y-4">
            <p>{w(`বাছা দোকানগুলোর মধ্যে ${count(blocked)}টি বন্ধ আছে। সেগুলোর লোকজন আবার ঢুকতে পারবেন।`, `${blocked} of the selected shops are blocked. Their people can enter again.`)}</p>
            <ErrorNote error={save.error} />
            <Button look="primary" className="w-full" busy={save.isPending} onClick={() => save.mutate({ action: "unblock" })}>{w("খুলে দিন", "Unblock")}</Button>
          </div>
        </Dialog>
      )}
      {answer && (
        <Dialog title={w(`${count(answer.done)}টি দোকানে হয়েছে, ${count(answer.skipped.length)}টিতে হয়নি`, `Done for ${answer.done}, not for ${answer.skipped.length}`)} onClose={() => { setAnswer(null); onClear(); }}>
          <p className="mb-2 text-ink-2">{w("এগুলোতে কিছু বদলায়নি:", "Nothing changed for these:")}</p>
          <ul className="divide-y divide-line border-y border-line">
            {answer.skipped.map((shop) => <li key={shop.id} className="py-2"><span className="font-medium">{shop.name}</span><span className="block text-sm text-ink-2">{`error.${shop.code}` in strings ? t(`error.${shop.code}` as StringKey) : shop.code}</span></li>)}
          </ul>
        </Dialog>
      )}
    </>
  );
}

function DaysForm({ names, number, busy, error, onClose, onSave }: { names: string; number: number; busy: boolean; error: unknown; onClose: () => void; onSave: (change: Change) => void }) {
  const { w, count, planName } = useWords();
  const plans = useQuery({ queryKey: ["admin", "settings"], queryFn: () => api<{ data: { plans: (PlanName & { monthly_price: string })[] } }>("GET", "admin/settings").then((r) => r.data) });
  const [plan, setPlan] = useState("");
  const [days, setDays] = useState("30");
  const [reason, setReason] = useState("");
  const parsed = Number(parseNumber(days, 0) ?? 0);
  return (
    <Dialog title={w(`${count(number)}টি দোকানে ফ্রি মেয়াদ`, `Free days for ${number} shops`)} onClose={onClose}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); onSave({ action: "days", plan: plan || null, days: parsed, reason: reason.trim() }); }}>
        <p className="text-ink-2">{names}</p>
        <SelectField label={w("প্ল্যান", "Plan")} value={plan} onChange={setPlan}>
          <option value="">{w("যার যে প্ল্যান চলছে সেটিই", "The plan each shop has now")}</option>
          {plans.data?.plans.filter((p) => p.id !== "free").map((p) => <option key={p.id} value={p.id}>{planName(p)}</option>)}
        </SelectField>
        <NumberField decimals={0} label={w("কত দিন", "Days")} value={days} onChange={setDays} />
        <TextField required label={w("কেন", "Why")} value={reason} onChange={setReason} maxLength={255} />
        <ErrorNote error={error ?? plans.error} />
        <Button type="submit" look="primary" className="w-full" busy={busy} disabled={parsed < 1 || parsed > 365 || !reason.trim()}>{w("যোগ করুন", "Give")}</Button>
      </form>
    </Dialog>
  );
}
