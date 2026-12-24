import { expect, test, vi } from "vitest";

vi.mock("expo-constants", () => ({ default: { expoConfig: { extra: { server: "http://test", build: 1 } } } }));
const { api, hasToken, setToken, wasSignedOut, watchToken } = await import("../src/api");
const answer = (status: number) => vi.stubGlobal("fetch", async () => new Response("{}", { status }));

test("the screens hear about every change of the token", async () => {
  const heard: boolean[] = [];
  watchToken(() => heard.push(hasToken()));
  setToken("1|abc");
  setToken(null);
  expect(heard).toEqual([true, false]);
  expect(wasSignedOut()).toBe(false);
});

test("a refused token signs the phone out and says so, and a wrong password does not", async () => {
  answer(401);
  await expect(api("POST", "auth/login", {})).rejects.toMatchObject({ code: "signed_out" });
  expect(wasSignedOut()).toBe(false);
  setToken("1|abc");
  await expect(api("GET", "auth/me")).rejects.toMatchObject({ status: 401 });
  expect([hasToken(), wasSignedOut()]).toEqual([false, true]);
  setToken("2|abc");
  expect(wasSignedOut()).toBe(false);
});
