/** The first line of a backup, for showing which file was chosen. The server checks the whole file and its signature. */
export type BackupHead = { made_at: string; shop: { name: string }; counts: { products: number; customers: number; sales: number } };

/** Null when the file is no backup. Undefined when this browser cannot look inside, so the server has to say. */
export async function readBackupHead(file: Blob): Promise<BackupHead | null | undefined> {
  if (typeof DecompressionStream === "undefined") return undefined;
  const reader = file.stream().pipeThrough(new DecompressionStream("gzip")).pipeThrough(new TextDecoderStream()).getReader();
  let text = "";
  try {
    while (!text.includes("\n")) {
      const { done, value } = await reader.read();
      if (done || text.length > 100_000) return null;
      text += value;
    }
    const head = JSON.parse(text.slice(0, text.indexOf("\n")));
    return head?.dokanos_backup && typeof head.shop?.name === "string" && head.counts ? head : null;
  } catch {
    return null;
  } finally {
    void reader.cancel().catch(() => {});
  }
}
