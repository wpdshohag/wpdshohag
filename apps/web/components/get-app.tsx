"use client";

import { Download, Share } from "lucide-react";
import { useEffect, useState, type MouseEvent, type ReactNode } from "react";
import { APP_LINK, leaveAppLink, useAppLink, useAppWay } from "@/lib/app-way";
import { useI18n } from "@/lib/i18n";
import { buttonClass, Dialog } from "./ui";

/** Put on the server by deploy/cpanel.sh. */
const apk = "/khatapati.apk";

/**
 * The offer to install Khatapati. An Android phone starts the download at once and is told how to finish; an iPhone cannot
 * open an APK and gets the way to its Home Screen; a computer shows a code for the phone's camera.
 */
export function useGetApp() {
  const way = useAppWay();
  const linked = useAppLink();
  const [open, setOpen] = useState(false);
  const [started, setStarted] = useState(false);
  const press = (event: MouseEvent) => {
    if (way === "android") setStarted(true);
    else event.preventDefault();
    setOpen(true);
  };
  const close = () => { setOpen(false); setStarted(false); leaveAppLink(); };
  return {
    offered: way !== "none",
    link: { href: apk, download: true, onClick: press },
    sheet: way !== "none" && (open || linked) && <Sheet way={way} started={started} onStart={() => setStarted(true)} onClose={close} />,
  };
}

/** For the top right corner. A narrow screen has room for one word. */
export function GetAppButton({ link, className = "" }: { link: ReturnType<typeof useGetApp>["link"]; className?: string }) {
  const { t } = useI18n();
  return (
    <a {...link} aria-label={t("app.get")} className={`flex min-h-10 shrink-0 items-center gap-1.5 rounded-md bg-brand-soft px-3 font-semibold whitespace-nowrap text-brand-ink hover:bg-brand hover:text-on-brand ${className}`}>
      <Download size={18} strokeWidth={2.2} aria-hidden /><span className="sm:hidden">{t("app.short")}</span><span className="hidden sm:inline">{t("app.get")}</span>
    </a>
  );
}

function Sheet({ way, started, onStart, onClose }: { way: "android" | "iphone" | "computer"; started: boolean; onStart: () => void; onClose: () => void }) {
  const { t } = useI18n();
  const download = (label: string, primary: boolean) => <a href={apk} download onClick={onStart} className={buttonClass(primary ? "primary" : "plain", "w-full")}><Download size={18} aria-hidden /> {label}</a>;
  if (way === "iphone") {
    return (
      <Dialog title={t("app.iphone.title")} onClose={onClose}>
        <Steps>
          <li>{t("app.iphone.open")}</li>
          <li><Share size={19} aria-hidden className="mr-1 inline align-[-3px]" /> {t("app.iphone.share")}</li>
          <li>{t("app.iphone.add")}</li>
        </Steps>
        <p className="mt-5 text-ink-2">{t("app.iphone.why")}</p>
      </Dialog>
    );
  }
  // The phone that reads the code shows its own steps.
  if (way === "computer") {
    return (
      <Dialog title={t("app.title")} onClose={onClose}>
        <div className="mb-6 flex items-center gap-5 max-sm:flex-col"><PhoneCode /><p className="text-lg">{t("app.code")}</p></div>
        {download(t("app.file"), false)}
      </Dialog>
    );
  }
  return (
    <Dialog title={t(started ? "app.started" : "app.title")} onClose={onClose}>
      {!started && <div className="mb-6">{download(t("app.get"), true)}</div>}
      <Steps><li>{t("app.android.open")}</li><li>{t("app.android.allow")}</li><li>{t("app.android.login")}</li></Steps>
      <p className="mt-5 text-ink-2">{t("app.android.note")}</p>
      {started && <div className="mt-4">{download(t("app.again"), false)}</div>}
    </Dialog>
  );
}

const Steps = ({ children }: { children: ReactNode }) => <ol className="list-decimal space-y-3 pl-6 text-lg marker:font-semibold marker:text-ink-2">{children}</ol>;

/** The code is drawn here, so the address is never sent to another service. Black on white in both themes, for the camera. */
function PhoneCode() {
  const { t } = useI18n();
  const [code, setCode] = useState<{ size: number; path: string } | null>(null);
  useEffect(() => {
    let gone = false;
    void import("uqr").then(({ encode }) => {
      const { data, size } = encode(`${location.origin}/welcome${APP_LINK}`, { border: 3 });
      if (!gone) setCode({ size, path: data.flatMap((row, y) => row.map((dark, x) => (dark ? `M${x} ${y}h1v1h-1z` : ""))).join("") });
    });
    return () => { gone = true; };
  }, []);
  return (
    <svg role="img" aria-label={t("app.code.label")} viewBox={`0 0 ${code?.size ?? 1} ${code?.size ?? 1}`} shapeRendering="crispEdges" className="size-44 shrink-0 rounded-md border border-line-strong bg-white">
      {code && <path d={code.path} fill="#000" />}
    </svg>
  );
}
