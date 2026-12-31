import { expect, test, vi } from "vitest";

vi.mock("expo-constants", () => ({ default: { expoConfig: { extra: { server: "http://test", build: 1 } } } }));
const { loadLogo, forgetLogo } = await import("../src/logo-copy");

test("a logo is fetched once, kept for receipts without internet, and gone after logout", async () => {
  let asked = 0;
  let id = "a";
  vi.stubGlobal("fetch", async () => { asked++; return new Response(JSON.stringify({ data: { id, image: `data:${id}` } })); });
  expect(await loadLogo("a")).toBe("data:a");
  vi.stubGlobal("fetch", async () => { throw new Error("no internet"); });
  expect(await loadLogo("a")).toBe("data:a");
  await expect(loadLogo("b")).rejects.toMatchObject({ code: "offline" });

  id = "b";
  vi.stubGlobal("fetch", async () => { asked++; return new Response(JSON.stringify({ data: { id, image: `data:${id}` } })); });
  expect(await loadLogo("b")).toBe("data:b");
  expect(asked).toBe(2);
  forgetLogo();
  expect(await loadLogo("b")).toBe("data:b");
  expect(asked).toBe(3);
});
