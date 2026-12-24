"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useI18n } from "@/lib/i18n";
import { Dialog } from "./ui";

type Detector = { detect: (source: HTMLVideoElement) => Promise<{ rawValue: string }[]> };
const ownDetector = () => (window as unknown as { BarcodeDetector?: new () => Detector }).BarcodeDetector;
const never = () => () => {};
const isTouch = () => matchMedia("(pointer: coarse)").matches;
/** Any phone with a camera can scan. On a computer without a reader the button stays hidden and a USB scanner works. */
export const useCanScan = () => useSyncExternalStore(never, () => !!navigator.mediaDevices?.getUserMedia && (!!ownDetector() || isTouch()), () => false);

/** Chrome on Android reads barcodes itself. An iPhone cannot, so it fetches a reader the first time, about 400 KB. */
async function makeDetector(): Promise<Detector> {
  const Own = ownDetector();
  if (Own) return new Own();
  const { BarcodeDetector, prepareZXingModule, ZXING_WASM_VERSION } = await import("barcode-detector/ponyfill");
  await prepareZXingModule({ overrides: { locateFile: () => `/app/scan/zxing_reader-${ZXING_WASM_VERSION}.wasm` }, fireImmediately: true });
  return new BarcodeDetector({ formats: ["ean_13", "ean_8", "upc_a", "upc_e", "code_128", "code_39", "itf", "qr_code"] });
}

/** Stays open so several products can be scanned. The same code counts again only after it leaves the frame. */
export function Scanner({ onCode, onClose }: { onCode: (code: string) => void; onClose: () => void }) {
  const { t } = useI18n();
  const video = useRef<HTMLVideoElement>(null);
  const handler = useRef(onCode);
  const [denied, setDenied] = useState(false);
  const [broken, setBroken] = useState(false);
  useEffect(() => { handler.current = onCode; }, [onCode]);

  useEffect(() => {
    let stream: MediaStream | null = null;
    let timer = 0;
    let stopped = false;
    let last = { code: "", misses: 0 };
    const reader = makeDetector();
    reader.catch(() => setBroken(true));
    const look = async () => {
      const detector = await reader;
      if (stopped || !video.current) return;
      const code = (await detector.detect(video.current).catch(() => []))[0]?.rawValue;
      if (code && code !== last.code) { last = { code, misses: 0 }; navigator.vibrate?.(30); handler.current(code); }
      else if (code) last.misses = 0;
      else if (++last.misses > 5) last = { code: "", misses: 0 };
      timer = window.setTimeout(() => void look().catch(() => {}), 180);
    };
    navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } }).then(async (opened) => {
      stream = opened;
      if (stopped || !video.current) return opened.getTracks().forEach((track) => track.stop());
      video.current.srcObject = opened;
      await video.current.play();
      void look().catch(() => {});
    }).catch(() => setDenied(true));
    return () => { stopped = true; clearTimeout(timer); stream?.getTracks().forEach((track) => track.stop()); };
  }, []);

  return (
    <Dialog title={t("pos.scan")} onClose={onClose}>
      {denied || broken ? <p role="alert">{t(denied ? "pos.scan.denied" : "pos.scan.broken")}</p> : (
        <>
          <video ref={video} muted playsInline className="aspect-[4/3] w-full rounded-md bg-ink object-cover" />
          <p className="mt-3 text-ink-2">{t("pos.scan.hint")}</p>
        </>
      )}
    </Dialog>
  );
}
