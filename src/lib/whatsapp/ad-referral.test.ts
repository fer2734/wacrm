import { describe, expect, it } from "vitest";
import { selectConversationAdOrigin, safeReferralUrl, type AdOriginCandidate } from "./ad-referral";

function row(id: string, date: string, sourceId: string, conversation_id = "chat-a", sender_type = "customer"): AdOriginCandidate {
  return { id, conversation_id, sender_type, created_at: date, ad_referral: { source_type: "ad", source_id: sourceId, source_url: "https://fb.me/test" } };
}

describe("conversation ad origin", () => {
  it("returns the first attribution once even when Meta repeats it or a page overlaps", () => {
    const first = row("1", "2026-12-01T12:00:00Z", "original");
    const later = row("2", "2026-12-03T12:00:00Z", "other");
    expect(selectConversationAdOrigin("chat-a", [later, first, first], first)).toMatchObject({ id: "1", referral: { source_id: "original" } });
    expect(selectConversationAdOrigin("chat-a", [later], first)).toMatchObject({ id: "1", referral: { source_id: "original" } });
  });

  it("does not leak another chat's or an agent's referral", () => {
    const unrelated = row("1", "2026-12-01T12:00:00Z", "wrong", "chat-b");
    const agent = row("2", "2026-12-01T12:00:00Z", "wrong", "chat-a", "agent");
    expect(selectConversationAdOrigin("chat-a", [unrelated, agent], unrelated)).toBeNull();
    expect(selectConversationAdOrigin("chat-a", [])).toBeNull();
  });

  it("uses a valid live referral and retains the secure link", () => {
    expect(selectConversationAdOrigin("chat-a", [row("1", "2026-12-01T12:00:00Z", "live")])?.referral.source_url).toBe("https://fb.me/test");
    expect(safeReferralUrl("https://facebook.com.attacker.invalid/post")).toBeUndefined();
  });
});
