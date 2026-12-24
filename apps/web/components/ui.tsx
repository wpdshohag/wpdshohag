"use client";

import clsx from "clsx";
import Link from "next/link";
import { createPortal } from "react-dom";
import { useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes } from "react";
import { ApiError, isUnreachable } from "@/lib/api";
import { dhakaDate } from "@/lib/date";
import { useI18n } from "@/lib/i18n";
import { parseNumber } from "@/lib/money";
import type { StringKey } from "@/lib/strings";
import { useTitleSlot } from "./phone-frame";

type ButtonLook = "primary" | "plain" | "danger" | "quiet";
const looks: Record<ButtonLook, string> = {
  primary: "bg-brand text-on-brand hover:bg-brand-hover font-semibold",
  plain: "border border-line-strong bg-sheet hover:bg-sunk font-medium",
  danger: "bg-khata text-sheet hover:brightness-90 font-semibold",
  quiet: "text-brand-ink hover:bg-brand-soft font-medium",
};
export const buttonClass = (look: ButtonLook = "plain", className?: string) =>
  clsx("inline-flex min-h-11 items-center justify-center gap-2 rounded-md px-4 leading-tight transition-colors disabled:opacity-50", looks[look], className);

export function Button({ look = "plain", busy, className, children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { look?: ButtonLook; busy?: boolean }) {
  const { t } = useI18n();
  return (
    <button type="button" {...rest} disabled={busy || rest.disabled} className={buttonClass(look, className)}>
      {busy ? t("common.saving") : children}
    </button>
  );
}

/** A way to a related page, above a list. On a phone it looks like something to tap. */
export const sideLinkClass = "inline-flex min-h-10 shrink-0 items-center rounded-md bg-sunk px-3 font-medium text-ink lg:bg-transparent lg:px-0 lg:font-normal lg:text-brand-ink lg:underline lg:underline-offset-4";

export const inputClass = "min-h-11 w-full rounded-md border border-line-strong bg-sheet px-3 aria-[invalid=true]:border-khata";

export function Field({ label, hint, error, optional, children }: {
  label: string; hint?: string; error?: string; optional?: boolean;
  children: (props: { id: string; "aria-invalid": boolean; "aria-describedby": string | undefined }) => ReactNode;
}) {
  const id = useId();
  const { t } = useI18n();
  const note = error ?? hint;
  return (
    <div>
      <label htmlFor={id} className="mb-1 block font-medium">
        {label} {optional && <span className="font-normal text-ink-3">({t("common.optional")})</span>}
      </label>
      {children({ id, "aria-invalid": !!error, "aria-describedby": note ? `${id}-note` : undefined })}
      {note && <p id={`${id}-note`} className={clsx("mt-1 text-sm", error ? "text-khata" : "text-ink-2")}>{note}</p>}
    </div>
  );
}

type TextProps = Omit<InputHTMLAttributes<HTMLInputElement>, "onChange" | "value"> & {
  label: string; hint?: string; error?: string; optional?: boolean; value: string; onChange: (value: string) => void;
};
export function TextField({ label, hint, error, optional, onChange, className, ...rest }: TextProps) {
  return (
    <Field {...{ label, hint, error, optional }}>
      {(props) => <input {...rest} {...props} className={clsx(inputClass, className)} onChange={(e) => onChange(e.target.value)} />}
    </Field>
  );
}

/** Accepts Bangla or English digits. The parent keeps what was typed and reads it with parseNumber. */
export function NumberField(props: TextProps & { decimals?: number }) {
  const { t } = useI18n();
  const { decimals = 2, error, ...rest } = props;
  const bad = rest.value !== "" && parseNumber(rest.value, decimals) === null;
  return <TextField inputMode="decimal" autoComplete="off" {...rest} error={error ?? (bad ? t("error.number") : undefined)} className={clsx("num", rest.className)} />;
}

export function SelectField({ label, hint, error, optional, onChange, children, ...rest }: Omit<SelectHTMLAttributes<HTMLSelectElement>, "onChange"> & {
  label: string; hint?: string; error?: string; optional?: boolean; onChange: (value: string) => void;
}) {
  return (
    <Field {...{ label, hint, error, optional }}>
      {(props) => <select {...rest} {...props} className={inputClass} onChange={(e) => onChange(e.target.value)}>{children}</select>}
    </Field>
  );
}

/** A row of choices where one is always selected. */
export function Choice<T extends string>({ label, value, options, onChange, hideLabel }: {
  label: string; value: T; options: { value: T; label: string }[]; onChange: (value: T) => void; hideLabel?: boolean;
}) {
  const name = useId();
  return (
    <fieldset className="min-w-0">
      <legend className={hideLabel ? "sr-only" : "mb-1 font-medium"}>{label}</legend>
      {/* On a phone, filters above a list stay on one line that slides sideways, so the list starts higher. */}
      <div className={clsx("flex flex-wrap gap-2", hideLabel && "[scrollbar-width:none] max-lg:-m-1 max-lg:flex-nowrap max-lg:overflow-x-auto max-lg:p-1")}>
        {options.map((option) => (
          <label key={option.value} className={clsx(
            "relative inline-flex shrink-0 min-h-11 cursor-pointer items-center rounded-md border px-3.5 font-medium has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-brand",
            option.value === value ? "border-brand bg-brand-soft text-brand-ink" : "border-line-strong bg-sheet hover:bg-sunk",
          )}>
            <input type="radio" name={name} className="sr-only" checked={option.value === value} onChange={() => onChange(option.value)} />
            {option.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const { t } = useI18n();
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    // showModal() focuses the close button. A form should start at its first box instead.
    // On a phone that opens the keyboard, so a list with small boxes, such as the bill, is left alone there.
    const box = "input:not([type=radio]):not([type=checkbox])";
    dialog?.querySelector<HTMLElement>(matchMedia("(pointer: coarse)").matches ? `[data-focus], form ${box}` : `[data-focus], ${box}`)?.focus();
    return () => dialog?.close();
  }, []);
  return (
    <dialog ref={ref} aria-labelledby={titleId} onCancel={(e) => { e.preventDefault(); onClose(); }}
      className="sheet m-auto max-h-(--sheet) w-full max-w-lg overflow-y-auto overscroll-contain rounded-lg bg-sheet p-0 max-sm:mb-(--keyboard) max-sm:max-w-none max-sm:rounded-b-none">
      <div className="sticky top-0 z-10 flex items-center justify-between gap-4 border-b border-line bg-sheet py-2 pr-2 pl-5">
        <h2 id={titleId} className="text-lg font-semibold">{title}</h2>
        <Button look="quiet" className="shrink-0 whitespace-nowrap" onClick={onClose}>{t("common.close")}</Button>
      </div>
      <div className="p-5 max-sm:pb-[calc(1.25rem+var(--bottom))]">{children}</div>
    </dialog>
  );
}

export function ErrorNote({ error }: { error: unknown }) {
  const { errorText, t } = useI18n();
  if (!error) return null;
  return (
    <p role="alert" className="rounded-md bg-khata-soft px-3 py-2 font-medium text-khata">
      {errorText(error)}
      {error instanceof ApiError && error.code === "plan_limit" && <> <Link href="/plan" className="whitespace-nowrap underline underline-offset-4">{t("sub.see")}</Link></>}
    </p>
  );
}

/** The message for one field of a rejected form. */
export function useFieldError(error: unknown) {
  const { t } = useI18n();
  return (field: string) => (error instanceof ApiError && error.fields[field] ? t("error.field") : undefined);
}

export function LoadError({ error, retry }: { error: unknown; retry: () => void }) {
  const { errorText, t } = useI18n();
  return (
    <div role="alert" className="border-y border-line bg-sheet px-5 py-10">
      <p className="mb-4 text-lg font-medium">{errorText(error)}</p>
      <div className="flex flex-wrap gap-2">
        <Button onClick={retry}>{t("common.retry")}</Button>
        {isUnreachable(error) && <Link href="/pos" className={buttonClass("primary")}>{t("offline.pos")}</Link>}
      </div>
    </div>
  );
}

export function Loading({ rows = 6 }: { rows?: number }) {
  return (
    <div aria-busy="true" className="divide-y divide-line border-y border-line bg-sheet">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center justify-between px-5 py-5">
          <span className="h-3.5 rounded-sm bg-sunk" style={{ width: `${34 - (i % 3) * 7}%` }} />
          <span className="h-3.5 w-16 rounded-sm bg-sunk" />
        </div>
      ))}
    </div>
  );
}

export function Empty({ title, hint, children }: { title: string; hint: string; children?: ReactNode }) {
  return (
    <div className="border-y border-line bg-sheet px-5 py-12">
      <h2 className="text-xl font-semibold">{title}</h2>
      <p className="mt-1 mb-5 max-w-prose text-ink-2">{hint}</p>
      {children}
    </div>
  );
}

/** On a phone, the name of a page below a tab stands in the top bar next to the way back. */
export function PageHead({ title, children }: { title: string; children?: ReactNode }) {
  const slot = useTitleSlot();
  if (slot) {
    return (
      <>
        {createPortal(<h1 className="truncate text-lg font-semibold">{title}</h1>, slot)}
        {children ? <header className="flex flex-wrap items-center gap-2 px-4 pt-4 pb-3">{children}</header> : <div className="h-4" />}
      </>
    );
  }
  return (
    <header className="flex flex-wrap items-center justify-between gap-3 px-4 pt-5 pb-4 lg:px-8 lg:pt-7">
      <h1 className="text-2xl font-bold">{title}</h1>
      {children}
    </header>
  );
}

export function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (value: string) => void; placeholder: string }) {
  return <input type="search" aria-label={placeholder} placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)} className={clsx(inputClass, "sm:max-w-sm")} />;
}

export function Pager({ page, pages, onChange }: { page: number; pages: number; onChange: (page: number) => void }) {
  const { t } = useI18n();
  if (pages < 2) return null;
  return (
    <nav className="flex items-center gap-3 px-4 py-4 lg:px-8">
      <Button disabled={page <= 1} onClick={() => onChange(page - 1)}>{t("common.previous")}</Button>
      <Button disabled={page >= pages} onClick={() => onChange(page + 1)}>{t("common.next")}</Button>
      <span className="text-ink-2">{t("common.page", { page, pages })}</span>
    </nav>
  );
}

export function Tag({ tone = "neutral", children }: { tone?: "neutral" | "khata" | "amber" | "green" | "brand"; children: ReactNode }) {
  return (
    <span className={clsx("inline-block rounded-sm px-1.5 text-sm leading-6 font-medium whitespace-nowrap", {
      neutral: "bg-sunk text-ink-2", khata: "bg-khata-soft text-khata", amber: "bg-amber-soft text-amber", green: "bg-green-soft text-green-deep", brand: "bg-brand-soft text-brand-ink",
    }[tone])}>{children}</span>
  );
}

export function ReasonDialog({ title, body, label, action, onClose, onConfirm, busy, error }: {
  title: string; body: string; label: string; action: string; onClose: () => void; onConfirm: (reason: string) => void; busy: boolean; error: unknown;
}) {
  const [reason, setReason] = useState("");
  return (
    <Dialog title={title} onClose={onClose}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); onConfirm(reason.trim()); }}>
        <p>{body}</p>
        <TextField label={label} value={reason} onChange={setReason} required maxLength={255} />
        <ErrorNote error={error} />
        <Button type="submit" look="danger" busy={busy} disabled={!reason.trim()} className="w-full">{action}</Button>
      </form>
    </Dialog>
  );
}

/** A date with one-tap choices counted from today. */
export function DateField({ label, value, onChange, days, required }: { required?: boolean; label: string; value: string; onChange: (value: string) => void; days: number[] }) {
  const { t, day } = useI18n();
  return (
    <div>
      <TextField optional={!required} required={required} type="date" label={label} value={value} onChange={onChange} />
      <div className="mt-2 flex flex-wrap gap-x-4">
        {days.map((count) => <button key={count} type="button" className="num min-h-9 text-brand-ink underline underline-offset-4" onClick={() => onChange(dhakaDate(count))}>{t("common.in_days", { count })}, {day(dhakaDate(count))}</button>)}
      </div>
    </div>
  );
}

export function TextArea({ label, hint, error, optional, onChange, rows = 4, ...rest }: { label: string; hint?: string; error?: string; optional?: boolean; value: string; rows?: number; placeholder?: string; onChange: (value: string) => void }) {
  return (
    <Field {...{ label, hint, error, optional }}>
      {(props) => <textarea {...rest} {...props} rows={rows} className={clsx(inputClass, "py-2 leading-relaxed")} onChange={(e) => onChange(e.target.value)} />}
    </Field>
  );
}

export const METHODS = ["cash", "bkash", "nagad", "bank"] as const;
export function useMethodOptions() {
  const { t } = useI18n();
  return METHODS.map((value) => ({ value, label: t(`method.${value}` as StringKey) }));
}
