/** Who wrote a chat line, as the visitor sees it. */
export type ChatSender = "customer" | "ai" | "admin";

export type RunPosition = {
  /** First line of a consecutive run by the same sender: shows the name. */
  startsRun: boolean;
  /** Last line of a run: shows the avatar (bottom-aligned, like most chat apps). */
  endsRun: boolean;
};

/**
 * Marks where each consecutive run of same-sender lines starts and ends, so
 * the widget shows the sender's name and avatar once per run instead of on
 * every bubble.
 */
export function markRuns(senders: readonly ChatSender[]): RunPosition[] {
  return senders.map((sender, i) => ({
    startsRun: i === 0 || senders[i - 1] !== sender,
    endsRun: i === senders.length - 1 || senders[i + 1] !== sender,
  }));
}
