import { describe, it, expect, beforeEach } from "vitest";
import { useI18nStore, t, getLanguage, LANGUAGES } from "./index";

describe("i18n", () => {
  beforeEach(() => {
    useI18nStore.setState({ language: "en" });
  });

  it("returns the key as-is in English", () => {
    expect(t("Inbox")).toBe("Inbox");
  });

  it("translates known keys in zh-CN", () => {
    useI18nStore.setState({ language: "zh-CN" });
    expect(t("Inbox")).toBe("收件箱");
    expect(t("Cancel")).toBe("取消");
  });

  it("falls back to the English key for untranslated strings", () => {
    useI18nStore.setState({ language: "zh-CN" });
    expect(t("Some untranslated string")).toBe("Some untranslated string");
  });

  it("interpolates params", () => {
    useI18nStore.setState({ language: "en" });
    expect(t("Showing {count} of {total}", { count: 5, total: 20 })).toBe(
      "Showing 5 of 20"
    );
  });

  it("tracks the current language", () => {
    expect(getLanguage()).toBe("en");
    useI18nStore.getState().setLanguage("zh-CN");
    expect(getLanguage()).toBe("zh-CN");
  });

  it("exposes both languages for the selector", () => {
    expect(LANGUAGES.map((l) => l.value)).toEqual(["zh-CN", "en"]);
  });
});
