import { expect, test } from "vitest";
import { appWay } from "./app-way";

const android = "Mozilla/5.0 (Linux; Android 14; SM-A145F) AppleWebKit/537.36 Chrome/143.0 Mobile Safari/537.36";
const iphone = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 Version/18.5 Mobile/15E148 Safari/604.1";
const mac = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.5 Safari/605.1.15";

test("each device is offered the app it can install", () => {
  expect(appWay(android, 5, false)).toBe("android");
  expect(appWay(iphone, 5, false)).toBe("iphone");
  expect(appWay(mac, 5, false)).toBe("iphone"); // An iPad.
  expect(appWay(mac, 0, false)).toBe("computer");
  expect(appWay("Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/143.0", 10, false)).toBe("computer");
});

test("the installed app offers nothing", () => {
  expect(appWay(android, 5, true)).toBe("none");
  expect(appWay(iphone, 5, true)).toBe("none");
});
