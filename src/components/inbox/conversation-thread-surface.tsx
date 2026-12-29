import { createElement, type ReactNode } from "react";

type Props = {
  conversationId: string | null;
  className: string;
  children: ReactNode;
};

/**
 * Keep MessageThread's data/cache hooks mounted, but replace the actual DOM
 * surface when its owning conversation changes. Reusing the same div for the
 * empty screen can retain orphaned publication cards from an earlier chat.
 */
export function ConversationThreadSurface({ conversationId, className, children }: Props) {
  const active = !!conversationId;
  return createElement(
    "div",
    {
      key: active ? `conversation:${conversationId}` : "empty-inbox",
      "data-crm-thread-state": active ? "active" : "empty",
      className,
    },
    children,
  );
}
