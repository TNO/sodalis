export interface TraceEntry {
  readonly id: number;
  readonly event: string;
  readonly timestamp: string;
  readonly details: string;
}

export function createConversationTrace(onChange: () => void) {
  let enabled = false;
  let entries: TraceEntry[] = [];
  let nextId = 0;
  let omitted = 0;
  let generation = 0;
  let size = 0;
  const maxSize = 20_000_000;
  return {
    enabled: () => enabled,
    entries: () => entries,
    omitted: () => omitted,
    start() { enabled = true; generation++; onChange(); },
    stop() { enabled = false; generation++; onChange(); },
    clear() { entries = []; size = 0; omitted = 0; onChange(); },
    close() { enabled = false; generation++; entries = []; size = 0; omitted = 0; onChange(); },
    capture() {
      if (!enabled) return undefined;
      const current = generation;
      return (record: Readonly<Record<string, unknown>>) => {
        if (!enabled || generation !== current) return;
        const details = JSON.stringify(record, null, 2);
        if (details.length > 1_000_000) {
          omitted += 1;
        } else {
          while (entries.length && (entries.length >= 2_000 || size + details.length > maxSize)) {
            size -= entries.shift()!.details.length;
            omitted += 1;
          }
          entries.push({
            id: ++nextId,
            event: typeof record.event === "string" ? record.event : "unknown",
            timestamp: typeof record.timestamp === "string" ? record.timestamp : "",
            details,
          });
          size += details.length;
        }
        onChange();
      };
    },
  };
}

export type ConversationTrace = ReturnType<typeof createConversationTrace>;
