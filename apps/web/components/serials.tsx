"use client";

import clsx from "clsx";
import { ScanBarcode, X } from "lucide-react";
import { useState } from "react";
import { useI18n } from "@/lib/i18n";
import { Scanner, useCanScan } from "./scanner";
import { Button, inputClass } from "./ui";

/** One spelling for each number, like on the server. */
export const cleanSerial = (text: string) => text.replace(/\s+/g, "").toUpperCase();

/** IMEI or serial numbers, typed, pasted as a list, scanned, or tapped from those in stock. */
export function SerialEntry({ name, value, onChange, needed, known = [] }: { name: string; value: string[]; onChange: (serials: string[]) => void; needed?: number; known?: string[] }) {
  const { t, count } = useI18n();
  const mayScan = useCanScan();
  const [text, setText] = useState("");
  const [scanning, setScanning] = useState(false);
  const add = (typed: string) => {
    const next = typed.split(/[\n,;\t]+/).map(cleanSerial).filter((serial) => serial && serial.length <= 60);
    onChange([...new Set([...value, ...next])]);
    setText("");
  };
  const free = known.filter((serial) => !value.includes(serial));
  return (
    <div className="mt-2">
      <div className="flex gap-2">
        <input aria-label={`${t("serial.numbers")}: ${name}`} placeholder={t("serial.enter")} autoComplete="off" autoCapitalize="characters" value={text} maxLength={2000} className={clsx(inputClass, "num min-w-0")}
          onChange={(e) => setText(e.target.value)}
          onPaste={(e) => { const pasted = e.clipboardData.getData("text"); if (/[\n,;\t]/.test(pasted)) { e.preventDefault(); add(pasted); } }}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (text.trim()) add(text); } }}
          // A number typed but not confirmed must not be lost.
          onBlur={() => { if (text.trim()) add(text); }} />
        {mayScan && <Button aria-label={t("pos.scan")} className="px-3" onClick={() => setScanning(true)}><ScanBarcode size={20} aria-hidden /></Button>}
      </div>
      {needed !== undefined && <p role="status" className={clsx("mt-1 text-sm", value.length === needed ? "text-ink-2" : "font-medium text-khata")}>{t("serial.count", { needed: count(needed), given: count(value.length) })}</p>}
      {value.length > 0 && (
        <ul className="mt-1 divide-y divide-line">
          {value.map((serial) => (
            <li key={serial} className="flex items-center justify-between gap-2">
              <span className="num min-w-0 truncate">{serial}</span>
              <button type="button" aria-label={t("serial.remove", { serial })} onClick={() => onChange(value.filter((s) => s !== serial))} className="grid size-9 shrink-0 place-items-center rounded-md text-ink-3 hover:bg-khata-soft hover:text-khata"><X size={16} aria-hidden /></button>
            </li>
          ))}
        </ul>
      )}
      {free.length > 0 && (needed === undefined || value.length < needed) && (
        <details className="mt-1">
          <summary className="min-h-9 py-1 text-brand-ink">{t("serial.choose")} ({count(free.length)})</summary>
          <div className="flex max-h-40 flex-wrap gap-x-4 overflow-y-auto">
            {free.map((serial) => <button key={serial} type="button" onClick={() => add(serial)} className="num min-h-10 underline decoration-line-strong underline-offset-4 hover:text-brand-ink">{serial}</button>)}
          </div>
        </details>
      )}
      {scanning && <Scanner onClose={() => setScanning(false)} onCode={(code) => add(code)} />}
    </div>
  );
}

/** Ticks pieces off a known list, such as those on one receipt. The number ticked is the quantity. */
export function SerialPick({ name, known, value, onChange }: { name: string; known: string[]; value: string[]; onChange: (serials: string[]) => void }) {
  const { t } = useI18n();
  return (
    <fieldset className="mt-1">
      <legend className="sr-only">{`${t("serial.which")} ${name}`}</legend>
      {known.map((serial) => (
        <label key={serial} className="flex min-h-10 cursor-pointer items-center gap-3">
          <input type="checkbox" className="size-5 accent-brand" checked={value.includes(serial)} onChange={(e) => onChange(e.target.checked ? [...value, serial] : value.filter((s) => s !== serial))} />
          <span className="num">{serial}</span>
        </label>
      ))}
    </fieldset>
  );
}
