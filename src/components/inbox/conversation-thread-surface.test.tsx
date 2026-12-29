import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ConversationThreadSurface } from "./conversation-thread-surface";

describe("inbox thread DOM identity", () => {
  const surface = (conversationId: string | null) =>
    ConversationThreadSurface({ conversationId, className: "surface", children: "content" });

  it("replaces the DOM on every conversation switch and on close", () => {
    const a = surface("chat-a");
    const b = surface("chat-b");
    const empty = surface(null);
    expect(a.key).not.toBe(b.key);
    expect(a.key).not.toBe(empty.key);
    expect(b.key).not.toBe(empty.key);
    expect(surface("chat-a").key).toBe(a.key);
    expect(empty.props).toMatchObject({ "data-crm-thread-state": "empty" });
    expect(a.props).toMatchObject({ "data-crm-thread-state": "active" });
  });

  it("renders a scoped empty surface without an origin card", () => {
    const html = renderToStaticMarkup(createElement(ConversationThreadSurface, {
      conversationId: null, className: "surface", children: "Selecciona una conversación",
    }));
    expect(html).toContain('data-crm-thread-state="empty"');
    expect(html).not.toContain("crm-ad-origin");
  });
});
