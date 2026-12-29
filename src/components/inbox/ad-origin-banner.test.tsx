import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AdOriginBanner } from "./ad-origin-banner";
import type { Message } from "@/types";

function referral(conversationId = "current", headline?: string): Message {
  return {
    id: "message-1", conversation_id: conversationId,
    sender_type: "customer", created_at: "2026-12-29T15:00:00Z",
    ad_referral: { source_type: "ad", source_id: "123456789012345678", headline },
  } as Message;
}

function render(messages: Message[]) {
  return renderToStaticMarkup(createElement(AdOriginBanner, {
    conversationId: "current", messages, resyncToken: 0,
  }));
}

describe("publication origin banner", () => {
  it("keeps the source identifier and touch-sized details action visible on phones", () => {
    const html = render([referral("current", "Anuncio de motos")]);
    expect(html).toContain("Publicación de origen · Meta");
    expect(html).toContain("Anuncio de motos");
    expect(html).toContain("ID: 123456789012345678");
    expect(html.match(/<span[^>]*>ID: 123456789012345678<\/span>/)?.[0]).not.toMatch(/hidden/);
    expect(html).toContain("min-h-[44px]");
    expect(html).toContain('aria-label="Ver publicación de origen"');
  });

  it("shows an ID-only referral without repeating the ID", () => {
    const html = render([referral()]);
    expect(html.match(/>ID 123456789012345678</g)).toHaveLength(1);
    expect(html).not.toContain("ID: 123456789012345678");
  });

  it("does not invent an origin or show a previous chat's referral", () => {
    expect(render([])).toBe("");
    expect(render([referral("different")])).toBe("");
  });
});
