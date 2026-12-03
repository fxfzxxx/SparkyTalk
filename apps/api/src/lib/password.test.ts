import { describe, expect, it } from "vitest";
import { hashPassword, hashToken, newSessionToken, verifyPassword } from "./password";

describe("password hashing", () => {
  it("verifies the right password and rejects others", async () => {
    const stored = await hashPassword("admin");
    expect(stored).not.toContain("admin");
    expect(await verifyPassword("admin", stored)).toBe(true);
    expect(await verifyPassword("Admin", stored)).toBe(false);
    expect(await verifyPassword("", stored)).toBe(false);
  });

  it("salts each hash", async () => {
    expect(await hashPassword("job")).not.toBe(await hashPassword("job"));
  });

  it("rejects malformed stored values", async () => {
    expect(await verifyPassword("x", "plain-text")).toBe(false);
  });
});

describe("session tokens", () => {
  it("are random and hash deterministically", () => {
    const a = newSessionToken();
    expect(a).not.toBe(newSessionToken());
    expect(hashToken(a)).toBe(hashToken(a));
    expect(hashToken(a)).not.toContain(a);
  });
});
