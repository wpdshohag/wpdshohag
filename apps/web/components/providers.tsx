"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { ApiError, isUnreachable } from "@/lib/api";
import { I18nProvider } from "@/lib/i18n";

const ToastContext = createContext<(message: string) => void>(() => {});
export const useToast = () => useContext(ToastContext);

export function Providers({ children }: { children: ReactNode }) {
  const [client] = useState(() => new QueryClient({
    defaultOptions: {
      // Requests are always tried: the browser's own idea of being online is often wrong.
      mutations: { networkMode: "always" },
      queries: { networkMode: "always", staleTime: 15_000, retry: (count, error) => count < 2 && !(error instanceof ApiError && error.status >= 400 && error.status < 500) && !isUnreachable(error) },
    },
  }));
  const [toast, setToast] = useState<{ message: string; id: number } | null>(null);
  const show = useCallback((message: string) => setToast({ message, id: Date.now() }), []);
  // The service worker keeps the app itself on the device. Development has none.
  useEffect(() => {
    if (process.env.NODE_ENV === "production") void navigator.serviceWorker?.register("/sw.js", { updateViaCache: "none" }).catch(() => {});
  }, []);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(timer);
  }, [toast]);

  return (
    <QueryClientProvider client={client}>
      <I18nProvider>
        <ToastContext value={show}>
          {children}
          <div role="status" className="no-print pointer-events-none fixed inset-x-0 bottom-20 z-50 flex justify-center px-4 lg:bottom-8">
            {toast && <p key={toast.id} className="rounded-md bg-ink px-4 py-2.5 font-medium text-page">{toast.message}</p>}
          </div>
        </ToastContext>
      </I18nProvider>
    </QueryClientProvider>
  );
}
