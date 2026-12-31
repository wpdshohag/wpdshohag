import { expect, test } from "vitest";
import { newAddress } from "./moved";

const at = (hostname: string, pathname = "/", search = "", hash = "") => ({ hostname, pathname, search, hash });

test("the old address leads to the same page at the new one", () => {
  expect(newAddress(at("dokanos.floeb.com", "/welcome", "?a=1", "#app"), false)).toBe("https://khatapati.floeb.com/welcome?a=1#app");
  expect(newAddress(at("dokanos.floeb.com", "/customers"), true)).toBe("https://khatapati.floeb.com/login#moved");
});

test("every other address stays", () => {
  expect(newAddress(at("khatapati.floeb.com"), true)).toBeNull();
  expect(newAddress(at("localhost"), false)).toBeNull();
});
