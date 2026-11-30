import { describe, it, expect } from "vitest";
import { redactText } from "./redactionEngine";

describe("redactText — API keys", () => {
  it("redacts GitHub tokens", () => {
    const secret = `ghp_${"A".repeat(20)}`;
    const result = redactText(`token is ${secret} ok`);
    expect(result.text).toBe("token is ⟨API_KEY_1⟩ ok");
    expect(result.items[0]?.type).toBe("API_KEY");
    expect(result.items[0]?.length).toBe(secret.length);
  });

  it("redacts github_pat_ tokens", () => {
    const secret = `github_pat_${"A1b2".repeat(6)}`;
    const result = redactText(secret);
    expect(result.text).toBe("⟨API_KEY_1⟩");
  });

  it("redacts Slack xoxb- tokens", () => {
    const result = redactText("xoxb-1234567890abcdefg");
    expect(result.text).toBe("⟨API_KEY_1⟩");
  });

  it("redacts Stripe-style live keys", () => {
    const secret = `sk_live_${"B".repeat(16)}`;
    const result = redactText(`key=${secret}`);
    expect(result.text).toBe("key=⟨API_KEY_1⟩");
  });

  it("redacts AWS access key IDs", () => {
    const result = redactText("AKIA1234567890ABCDEF");
    expect(result.text).toBe("⟨API_KEY_1⟩");
  });

  it("redacts Google API keys", () => {
    const secret = `AIza${"c".repeat(35)}`;
    const result = redactText(secret);
    expect(result.text).toBe("⟨API_KEY_1⟩");
  });

  it("redacts generic sk- prefixed keys", () => {
    const secret = `sk-abcdef1234567890abcdef1234567890`;
    const result = redactText(secret);
    expect(result.text).toBe("⟨API_KEY_1⟩");
  });

  it("redacts JWTs", () => {
    const jwt = "eyJhbGciOiJIUzI1NiJ9.eyJkYXRhIjoidGVzdCJ9.c2lnbmF0dXJl";
    const result = redactText(`auth: ${jwt}`);
    expect(result.text).toBe("auth: ⟨API_KEY_1⟩");
    // The JWT is also a high-entropy token — API_KEY (higher priority) must
    // win and the overlap must not produce a second span.
    expect(result.count).toBe(1);
    expect(result.items[0]?.type).toBe("API_KEY");
  });

  it("redacts Bearer tokens but keeps the word Bearer", () => {
    const result = redactText("Bearer abcdefghijklmnopqrstuvwxyz1234");
    expect(result.text).toBe("Bearer ⟨API_KEY_1⟩");
  });

  it("numbers placeholders per type in order", () => {
    const result = redactText(`ghp_${"A".repeat(20)} and AKIA1234567890ABCDEF`);
    expect(result.text).toBe("⟨API_KEY_1⟩ and ⟨API_KEY_2⟩");
    expect(result.count).toBe(2);
  });
});

describe("redactText — OTP codes", () => {
  it("redacts digits after Chinese keywords", () => {
    const result = redactText("您的验证码是 883901，请勿泄露");
    expect(result.text).toContain("⟨OTP_1⟩");
    expect(result.text).not.toContain("883901");
    expect(result.items[0]?.type).toBe("OTP");
  });

  it("redacts digits after 授权码", () => {
    const result = redactText("授权码：1234 请输入");
    expect(result.text).toBe("授权码：⟨OTP_1⟩ 请输入");
  });

  it("redacts digits after English keywords", () => {
    const result = redactText("Your verification code is 883901");
    expect(result.text).toBe("Your verification code is ⟨OTP_1⟩");
  });

  it("redacts space-separated codes", () => {
    const result = redactText("verification code: 839 201");
    expect(result.text).toBe("verification code: ⟨OTP_1⟩");
  });

  it("redacts after password keyword", () => {
    const result = redactText("password: 123456");
    expect(result.text).toBe("password: ⟨OTP_1⟩");
  });

  it("does not redact digits without a nearby keyword", () => {
    const result = redactText("Order 883901 shipped today");
    expect(result.text).toBe("Order 883901 shipped today");
    expect(result.count).toBe(0);
  });
});

describe("redactText — ID cards", () => {
  it("redacts an 18-digit Chinese ID", () => {
    const result = redactText("身份证号 110101199003077758 备案");
    expect(result.text).toBe("身份证号 ⟨ID_CARD_1⟩ 备案");
    expect(result.items[0]?.type).toBe("ID_CARD");
  });

  it("redacts IDs ending in X", () => {
    const result = redactText("11010119900307775X");
    expect(result.text).toBe("⟨ID_CARD_1⟩");
  });

  it("does not redact 17-digit runs", () => {
    const result = redactText("11010119900307775");
    expect(result.count).toBe(0);
  });
});

describe("redactText — bank cards", () => {
  it("redacts Luhn-valid 16-digit cards", () => {
    const result = redactText("卡号 4111111111111111 到账");
    expect(result.text).toBe("卡号 ⟨BANK_CARD_1⟩ 到账");
    expect(result.items[0]?.type).toBe("BANK_CARD");
  });

  it("redacts space-formatted cards", () => {
    const result = redactText("4111 1111 1111 1111");
    expect(result.text).toBe("⟨BANK_CARD_1⟩");
  });

  it("does not redact Luhn-invalid digit runs", () => {
    const result = redactText("1234567890123456");
    expect(result.text).toBe("1234567890123456");
    expect(result.count).toBe(0);
  });
});

describe("redactText — phones", () => {
  it("redacts bare Chinese mobile numbers", () => {
    const result = redactText("请联系 13812345678 谢谢");
    expect(result.text).toBe("请联系 ⟨PHONE_1⟩ 谢谢");
    expect(result.items[0]?.type).toBe("PHONE");
  });

  it("redacts +86 prefixed numbers including the prefix", () => {
    const result = redactText("+86 13812345678");
    expect(result.text).toBe("⟨PHONE_1⟩");
    expect(result.items[0]?.length).toBe("+86 13812345678".length);
  });

  it("does not redact numbers without the 1[3-9] prefix", () => {
    const result = redactText("call 22886699");
    expect(result.count).toBe(0);
  });
});

describe("redactText — entropy detector", () => {
  it("redacts high-entropy mixed tokens as SECRET", () => {
    const result = redactText("db_password=Xk9mZ7aQ2wL5pV8tR7nY3");
    expect(result.text).toContain("⟨SECRET_1⟩");
    expect(result.text).not.toContain("Xk9mZ7aQ2wL5pV8tR7nY3");
    expect(result.items[0]?.type).toBe("SECRET");
  });

  it("ignores ordinary prose", () => {
    const result = redactText("The quick brown fox jumps over the lazy dog near internationalization.");
    expect(result.count).toBe(0);
  });

  it("ignores repetitive strings below the entropy threshold", () => {
    const result = redactText("Ab1Ab1Ab1Ab1Ab1Ab1Ab1Ab1");
    expect(result.count).toBe(0);
  });

  it("ignores tokens without digits or uppercase", () => {
    expect(redactText("abcdefghijabcdefghij").count).toBe(0);
    expect(redactText("ABCDEFGHIJABCDEFGHIJ").count).toBe(0);
  });
});

describe("redactText — custom terms", () => {
  it("redacts user-defined terms", () => {
    const result = redactText("Project Falcon 由张三负责", {
      customTerms: ["Project Falcon", "张三"],
    });
    expect(result.text).toBe("⟨KEYWORD_1⟩ 由⟨KEYWORD_2⟩负责");
    expect(result.items.map((i) => i.type)).toEqual(["KEYWORD", "KEYWORD"]);
  });

  it("matches custom terms case-insensitively", () => {
    const result = redactText("project falcon launch", { customTerms: ["Project Falcon"] });
    expect(result.text).toBe("⟨KEYWORD_1⟩ launch");
  });

  it("escapes regex metacharacters in terms", () => {
    const result = redactText("C++ vs (Java)", { customTerms: ["C++", "(Java)"] });
    expect(result.text).toBe("⟨KEYWORD_1⟩ vs ⟨KEYWORD_2⟩");
  });
});

describe("redactText — options and behavior", () => {
  it("respects detector toggles", () => {
    expect(redactText("13812345678", { phones: false }).count).toBe(0);
    expect(redactText("验证码 883901", { otp: false }).count).toBe(0);
    expect(redactText(`ghp_${"A".repeat(20)}`, { apiKeys: false }).count).toBe(0);
    expect(redactText("4111111111111111", { bankCards: false }).count).toBe(0);
    expect(redactText("110101199003077758", { idCards: false }).count).toBe(0);
  });

  it("returns input unchanged for empty input", () => {
    const result = redactText("");
    expect(result).toEqual({ text: "", count: 0, items: [] });
  });

  it("masks previews: first 3 chars, last 2 chars", () => {
    const secret = `sk_live_ABCDEFGHIJKLMNOP`;
    const result = redactText(secret);
    expect(result.items[0]?.preview).toBe("sk_…OP");
    expect(result.items[0]?.preview).not.toContain("ABCDEFGHI");
  });

  it("fully bullets short previews", () => {
    const result = redactText("password: 1234");
    expect(result.items[0]?.preview).toBe("••••");
  });

  it("never returns the original value anywhere in the result items", () => {
    const secret = `ghp_${"Xy9z".repeat(8)}`;
    const result = redactText(secret);
    const serialized = JSON.stringify(result.items);
    expect(serialized).not.toContain(secret);
  });
});
