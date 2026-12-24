"use client";

import { useState } from "react";
import { useI18n } from "@/lib/i18n";
import { Field, inputClass } from "./ui";

export function PasswordField({ value, onChange, autoComplete, hint, error, label }: {
  value: string; onChange: (value: string) => void; autoComplete: "current-password" | "new-password"; hint?: string; error?: string; label?: string;
}) {
  const { t } = useI18n();
  const [visible, setVisible] = useState(false);
  return (
    <Field label={label ?? t("auth.password")} hint={hint} error={error}>
      {(props) => (
        <div className="relative">
          <input {...props} required type={visible ? "text" : "password"} autoComplete={autoComplete} className={`${inputClass} pr-20`} value={value} onChange={(e) => onChange(e.target.value)} />
          <button type="button" className="absolute inset-y-0 right-0 px-3 font-medium text-brand-ink" onClick={() => setVisible(!visible)}>{t(visible ? "common.hide" : "common.show")}</button>
        </div>
      )}
    </Field>
  );
}
