import { expect, test } from "vitest";
import { isTab, parentOf, step } from "./phone-page";

test("the back button has somewhere to go on every page", () => {
  expect(parentOf("/customers/view")).toBe("/customers");
  expect(parentOf("/sales/challan")).toBe("/sales");
  expect(parentOf("/expenses")).toBe("/");
  expect([isTab("/"), isTab("/pos"), isTab("/sales"), isTab("/customers/view")]).toEqual([true, true, false, false]);
});

test("pages slide in, slide out on the way back, and tabs do not slide", () => {
  let at = step([], "/customers");
  expect(at.move).toBe("none");
  at = step(at.trail, "/customers/view");
  expect(at).toEqual({ trail: ["/customers", "/customers/view"], move: "in" });
  at = step(at.trail, "/sales/view");
  at = step(at.trail, "/customers/view");
  expect(at).toEqual({ trail: ["/customers", "/customers/view"], move: "out" });
  expect(step(at.trail, "/pos").move).toBe("none");
  expect(step(at.trail, "/customers/view").move).toBe("none");
});
