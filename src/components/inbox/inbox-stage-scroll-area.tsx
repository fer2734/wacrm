"use client";

import { Component, createRef, type ReactNode } from "react";
import { ScrollArea } from "@/components/ui/scroll-area";
import { firstVisibleRowIndex, nextInboxScrollAnchor, type InboxScrollAnchor } from "@/lib/inbox/inbox-scroll-anchor";

type Props = {
  ids: readonly string[];
  order: string;
  filterKey: string;
  activeId: string | null;
  activeStageAt: string | null;
  children: ReactNode;
};
type Snapshot = { scrollTop: number; anchor: InboxScrollAnchor | null };
const viewportSelector = '[data-slot="scroll-area-viewport"]';
const rowSelector = "[data-inbox-conversation-id]";

/**
 * React moves keyed chat rows in the DOM when their stage date changes.
 * Capture the actual viewport immediately before that commit and restore
 * its visual anchor afterwards instead of letting native scroll anchoring
 * follow the updated row to the beginning of the list.
 */
export class InboxStageScrollArea extends Component<Props, object, Snapshot | null> {
  private root = createRef<HTMLDivElement>();

  getSnapshotBeforeUpdate(previous: Readonly<Props>): Snapshot | null {
    const { ids, order, filterKey, activeId, activeStageAt } = this.props;
    if (!order.startsWith("stage") || previous.order !== order ||
        previous.filterKey !== filterKey || previous.ids === ids ||
        (previous.ids.length === ids.length && previous.ids.every((id, i) => id === ids[i]))) {
      return null;
    }
    const viewport = this.root.current?.querySelector<HTMLElement>(viewportSelector);
    if (!viewport || viewport.clientHeight === 0) return null;
    const scrollTop = viewport.scrollTop;
    if (scrollTop <= 1) return { scrollTop: 0, anchor: null };

    const top = viewport.getBoundingClientRect().top;
    const rows = Array.from(viewport.querySelectorAll<HTMLElement>(rowSelector));
    const firstIndex=firstVisibleRowIndex(rows.length,i=>rows[i].getBoundingClientRect().bottom>top);
    const first=firstIndex>=0?rows[firstIndex]:undefined;
    const firstId = first?.dataset.inboxConversationId;
    const moved = activeId && activeId === previous.activeId &&
      activeStageAt !== previous.activeStageAt &&
      previous.ids.indexOf(activeId) !== ids.indexOf(activeId) ? activeId : null;
    return {
      scrollTop,
      anchor: first && firstId ? nextInboxScrollAnchor(
        previous.ids, ids, firstId, first.getBoundingClientRect().top - top, moved,
      ) : null,
    };
  }

  componentDidUpdate(_previous: Readonly<Props>, _state: Readonly<object>, snapshot: Snapshot | null) {
    if (!snapshot) return;
    const viewport = this.root.current?.querySelector<HTMLElement>(viewportSelector);
    if (!viewport || viewport.clientHeight === 0) return;
    const anchor = snapshot.anchor;
    const row = anchor && Array.from(viewport.querySelectorAll<HTMLElement>(rowSelector))
      .find(item => item.dataset.inboxConversationId === anchor.id);
    if (row && anchor) {
      viewport.scrollTop += row.getBoundingClientRect().top - viewport.getBoundingClientRect().top - anchor.offset;
    } else {
      viewport.scrollTop = snapshot.scrollTop;
    }
  }

  render() {
    return (
      <div ref={this.root} className="flex min-h-0 flex-1 flex-col">
        <ScrollArea className={this.props.order.startsWith("stage") ?
          "min-h-0 flex-1 [&_[data-slot=scroll-area-viewport]]:[overflow-anchor:none]" : "min-h-0 flex-1"}>
          {this.props.children}
        </ScrollArea>
      </div>
    );
  }
}
