import { beforeEach, expect, test, vi } from "vitest";
import { ApiError } from "@web/errors";
import type { QueuedSale } from "../src/store";

const api = vi.hoisted(() => vi.fn());
vi.mock("../src/api", async () => ({ ...(await import("@web/errors")), api, failedJustNow: () => false }));
const { queuedSale, putQueued, forgetPhone, removeQueued, queuedSales } = await import("../src/store");
const { syncQueue } = await import("../src/till");

const sale = (id: string, soldAt: string, userId = "u1") => ({ id, userId, shopId: "s1", branchId: "b1", soldAt, state: "pending", body: { client_id: id }, view: { number: "-" } }) as unknown as QueuedSale;
const now = Date.now();
const at = (minutes: number) => new Date(now + minutes * 60_000).toISOString();
const posts = () => api.mock.calls.filter(([method]) => method === "POST");

beforeEach(async () => {
  api.mockReset();
  for (const old of await queuedSales()) await removeQueued(old.id);
});
const answer = (post: (body: { client_id: string }) => unknown, user = "u1") => api.mockImplementation(async (method: string, _: string, body: { client_id: string }) => (method === "GET" ? { data: { id: user } } : { data: await post(body) }));

test("waiting sales go out oldest first, each to the shop and branch it was made in", async () => {
  await putQueued(sale("b", at(2)));
  await putQueued(sale("a", at(1)));
  answer(({ client_id }) => ({ id: `server-${client_id}`, number: `S-${client_id}` }));
  expect(await syncQueue("u1")).toBe(2);
  expect(posts().map((call) => call[2].client_id)).toEqual(["a", "b"]);
  expect(posts()[0][3]).toEqual({ shop: "s1", branch: "b1" });
  expect(await queuedSale("a")).toMatchObject({ state: "synced", serverId: "server-a", view: { number: "S-a" } });
  expect(await syncQueue("u1")).toBe(0);
  expect(posts()).toHaveLength(2);
});

test("two calls at once send a sale once", async () => {
  await putQueued(sale("a", at(1)));
  answer(() => ({ id: "x", number: "S" }));
  await Promise.all([syncQueue("u1"), syncQueue("u1")]);
  expect(posts()).toHaveLength(1);
});

test("a lost connection leaves everything waiting under the same ID", async () => {
  await putQueued(sale("a", at(1)));
  await putQueued(sale("b", at(2)));
  answer(() => { throw new ApiError(0, "offline", ""); });
  expect(await syncQueue("u1")).toBe(0);
  expect(posts()).toHaveLength(1);
  expect(await queuedSale("a")).toMatchObject({ state: "pending", body: { client_id: "a" } });
});

test("a sale the server refuses is kept with the reason, and the next one still goes", async () => {
  await putQueued(sale("a", at(1)));
  await putQueued(sale("b", at(2)));
  answer(({ client_id }) => { if (client_id === "a") throw new ApiError(422, "validation_failed", "no"); return { id: "x", number: "S" }; });
  expect(await syncQueue("u1")).toBe(1);
  expect(await queuedSale("a")).toMatchObject({ state: "failed", error: { code: "validation_failed" } });
});

test("another person's sales are never sent, nor removed at logout", async () => {
  await putQueued(sale("a", at(1), "u2"));
  answer(() => ({ id: "x", number: "S" }));
  expect(await syncQueue("u1")).toBe(0);
  await putQueued(sale("b", at(1)));
  answer(() => ({ id: "x", number: "S" }), "u2");
  expect(await syncQueue("u1")).toBe(0);
  expect(posts()).toHaveLength(0);
  await forgetPhone();
  expect(await queuedSales()).toHaveLength(2);
});
