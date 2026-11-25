type Call = (name: string, args?: Record<string, unknown>) => Promise<Record<string, unknown>>;
type Reading = Record<string, unknown> & { sensor_uri: string; property: string; timestamp: string; sequence: number };

export interface LatestReadings {
  readonly simulationTime: string;
  readonly readings: readonly Record<string, unknown>[];
  readonly truncated: boolean;
}

export class CatchingUpError extends Error {}

const MAX_READINGS = 500;
const PAGE_SIZE = 1_000;

/** Date.parse alone discards the replay clock's microsecond precision. */
function isLater(left: string, right: string): boolean {
  const seconds = Math.floor(Date.parse(left) / 1_000) - Math.floor(Date.parse(right) / 1_000);
  if (seconds !== 0) return seconds > 0;
  const fraction = (value: string) => /\.(\d+)/.exec(value)?.[1] ?? "";
  const a = fraction(left);
  const b = fraction(right);
  const precision = Math.max(a.length, b.length);
  return a.padEnd(precision, "0") > b.padEnd(precision, "0");
}

const isTime = (value: unknown): value is string => typeof value === "string" && !Number.isNaN(Date.parse(value));

function validatePage(page: Record<string, unknown>, end: string, cursor: number): Reading[] {
  if (page.through !== end || !Array.isArray(page.events) || typeof page.has_more !== "boolean") {
    throw new Error("Malformed sensor page.");
  }
  let previous = cursor;
  const events = page.events.map((event: unknown) => {
    const item = event as Record<string, unknown> | null;
    if (!item || typeof item !== "object" || Array.isArray(item) ||
        typeof item.sensor_uri !== "string" || typeof item.target_uri !== "string" ||
        typeof item.property !== "string" || !isTime(item.timestamp) ||
        !Number.isSafeInteger(item.sequence) || (item.sequence as number) <= previous) {
      throw new Error("Malformed sensor event.");
    }
    previous = item.sequence as number;
    return item as Reading;
  });
  if (page.has_more && (events.length === 0 || page.next_after_sequence !== previous)) {
    throw new Error("Malformed sensor page cursor.");
  }
  return events;
}

/**
 * Latest reading per (sensor_uri, property), tailed from `query_sensor_data` with an
 * `after_sequence` cursor. The simulator assigns sequences in availability order, so events
 * that become visible after an advance always lie beyond the cursor.
 */
export function createLatestReadingIndex(call: Call, waitMs = 2_500) {
  let completeAt: string | undefined;
  // End of the newest folded page; may be ahead of completeAt after a failed or unfinished catch-up.
  let foldedAt: string | undefined;
  let cursor = 0;
  let latest = new Map<string, Reading>();
  let running: Promise<void> | undefined;

  async function catchUp(end: string): Promise<void> {
    if (foldedAt !== undefined && isLater(foldedAt, end)) {
      completeAt = foldedAt = undefined;
      cursor = 0;
      latest = new Map();
    }
    for (let more = true; more;) {
      const page = await call("query_sensor_data", { end, after_sequence: cursor, limit: PAGE_SIZE });
      const events = validatePage(page, end, cursor);
      for (const event of events) {
        const key = JSON.stringify([event.sensor_uri, event.property]);
        const previous = latest.get(key);
        if (!previous || !isLater(previous.timestamp, event.timestamp)) latest.set(key, event);
      }
      if (events.length) cursor = events[events.length - 1].sequence;
      foldedAt = end;
      more = page.has_more === true;
    }
    completeAt = end;
  }

  async function current(): Promise<LatestReadings> {
    for (;;) {
      const session = await call("get_session");
      const clock = session.simulation_time;
      if (!isTime(clock)) throw new Error("Malformed session clock.");
      // A newer catch-up may already have folded pages beyond completeAt; never label those as `clock`.
      if (clock === completeAt && foldedAt === completeAt) return snapshot(clock);
      // Concurrent requests share one catch-up, then re-check the clock.
      running ??= catchUp(clock).finally(() => { running = undefined; });
      await running;
    }
  }

  function snapshot(simulationTime: string): LatestReadings {
    const readings = [...latest.values()].sort((left, right) =>
      left.sensor_uri < right.sensor_uri ? -1 : left.sensor_uri > right.sensor_uri ? 1
        : left.property < right.property ? -1 : left.property > right.property ? 1 : 0);
    return { simulationTime, readings: readings.slice(0, MAX_READINGS), truncated: readings.length > MAX_READINGS };
  }

  return {
    /** Starts catching up in the background without reporting failures. */
    warm(): void {
      current().catch(() => undefined);
    },
    /** Rejects with CatchingUpError when not complete within `waitMs`; catch-up continues meanwhile. */
    async read(): Promise<LatestReadings> {
      const result = current();
      result.catch(() => undefined);
      let timer: NodeJS.Timeout | undefined;
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new CatchingUpError("Latest readings are still being indexed.")), waitMs);
      });
      try {
        return await Promise.race([result, timeout]);
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
