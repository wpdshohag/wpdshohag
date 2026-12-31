import { api } from "./api";
import { preference, prefer } from "./disk";

/** The picture of the open shop stays on this phone until logout, so a receipt without internet has it too. */
type Kept = { id: string; image: string };
let last: Kept | null = null;
function kept(): Kept | null {
  try { return (last ??= JSON.parse(preference("logo") ?? "null")); } catch { return null; }
}
export function forgetLogo() {
  last = null;
  prefer("logo", null);
}

/** A changed logo has a new ID, so a picture this phone already has is never asked for again. */
export async function loadLogo(id: string): Promise<string> {
  const copy = kept();
  if (copy?.id === id) return copy.image;
  const { data } = await api<{ data: Kept }>("GET", "shop/logo");
  last = data;
  prefer("logo", JSON.stringify(data));
  return data.image;
}
