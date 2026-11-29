import "@testing-library/jest-dom/vitest";
import { useI18nStore } from "@/i18n";

// Tests assert English UI text: pin the language to English so `t()` returns
// the English source key, keeping existing assertions valid.
useI18nStore.setState({ language: "en" });
