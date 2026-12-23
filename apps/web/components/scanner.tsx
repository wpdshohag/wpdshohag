"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useI18n } from "@/lib/i18n";
import { Dialog } from "./ui";

type Detector = { detect: (source: HTMLVideoElement) => Promise<{ rawValue: string }[]> };
const detectorClass = () => (window as unknown as { BarcodeDetector?: new () => Detector }).BarcodeDetector;
const never = () => () => {};
/** Chrome on Android can read barcodes itself. Elsewhere the button stays hidden and a USB scanner works. */
export const useCanScan = () => useSyncExternalStore(never, () => !!detectorClass() && !!navigator.mediaDevices?.getUserMedia, () => false);

/** Stays open so several products can be scanned. The same code counts again only after it leaves the frame. */
export function Scanner({ onCode, onClose }: { onCode: (code: string) => void; onClose: () => void }) {
  const { t } = useI18n();
  const video = useRef<HTMLVideoElement>(null);
  const handler = useRef(onCode);
  const [denied, setDenied] = useState(false);
  useEffect(() => { handler.current = onCode; }, [onCode]);

  useEffect(() => {
    let stream: MediaStream | null = null;
    let timer = 0;
    let stopped = false;
    let last = { code: "", misses: 0 };
    const detector = new (detectorClass()!)();
    const look = async () => {
      if (stopped || !video.current) return;
      const code = (await detector.detect(video.current).catch(() => []))[0]?.rawValue;
      if (code && code !== last.code) { last = { code, misses: 0 }; navigator.vibrate?.(30); handler.current(code); }
      else if (code) last.misses = 0;
      else if (++last.misses > 5) last = { code: "", misses: 0 };
      timer = window.setTimeout(look, 180);
    };
    navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } }).then(async (opened) => {
      stream = opened;
      if (stopped || !video.current) return opened.getTracks().forEach((track) => track.stop());
      video.current.srcObject = opened;
      await video.current.play();
      void look();
    }).catch(() => setDenied(true));
    return () => { stopped = true; clearTimeout(timer); stream?.getTracks().forEach((track) => track.stop()); };
  }, []);

  return (
    <Dialog title={t("pos.scan")} onClose={onClose}>
      {denied ? <p role="alert">{t("pos.scan.denied")}</p> : (
        <>
          <video ref={video} muted playsInline className="aspect-[4/3] w-full rounded-md bg-ink object-cover" />
          <p className="mt-3 text-ink-2">{t("pos.scan.hint")}</p>
        </>
      )}
    </Dialog>
  );
}
