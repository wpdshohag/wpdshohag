"use client";

import { useState } from "react";
import type { NewGoogle } from "@/components/google";
import { VerifyForm } from "@/components/verify-form";

export default function Page() {
  const [google, setGoogle] = useState<NewGoogle | null>(null);
  return google ? <VerifyForm key="google" purpose="google" google={google} /> : <VerifyForm purpose="register" onGoogle={setGoogle} />;
}
