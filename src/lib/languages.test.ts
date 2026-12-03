import { describe, expect, test } from "bun:test";
import { isLanguage, language, preferredLanguage } from "./languages";

describe("preferredLanguage", () => {
  test("takes the first supported browser language, ignoring the region", () => {
    expect(preferredLanguage(["es-MX", "en-US"])).toBe("es");
    expect(preferredLanguage(["nl-NL", "pt-BR"])).toBe("pt");
    expect(preferredLanguage(["zh-Hans-CN"])).toBe("zh");
  });

  test("falls back to English", () => {
    expect(preferredLanguage(["nl", "sv"])).toBe("en");
    expect(preferredLanguage([])).toBe("en");
  });
});

test("isLanguage and language", () => {
  expect(isLanguage("fr")).toBe(true);
  expect(isLanguage("xx")).toBe(false);
  expect(isLanguage(undefined)).toBe(false);
  expect(language("ja").speech).toBe("ja-JP");
});
