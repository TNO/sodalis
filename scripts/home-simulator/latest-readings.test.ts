import { expect, it } from "vitest";
import { createLatestReadingIndex } from "./latest-readings.js";

const C1 = "2025-02-15T09:30:00+00:00";
const C2 = "2025-02-15T09:40:00+00:00";
const door = "https://example.org/apartment-v1/door";
const windowSensor = "https://example.org/apartment-v1/window";

function reading(sequence: number, sensor: string, timestamp: string) {
  return { sequence, timestamp, sensor_uri: sensor, target_uri: `${sensor}-target`, property: "Open", value: true };
}

/** Each tool call waits until the test answers it, so interleavings are explicit. */
function controllableCall() {
  const pending: { name: string; args?: Record<string, unknown>; answer: (value: Record<string, unknown>) => void }[] = [];
  const call = (name: string, args?: Record<string, unknown>) =>
    new Promise<Record<string, unknown>>((answer) => { pending.push({ name, args, answer }); });
  const next = async (name: string) => {
    for (let attempt = 0; attempt < 100; attempt += 1) {
      const index = pending.findIndex((item) => item.name === name);
      if (index >= 0) return pending.splice(index, 1)[0];
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    throw new Error(`No pending ${name} call.`);
  };
  return { call, next };
}

it("never labels readings from a newer clock with an older simulation time", async () => {
  const { call, next } = controllableCall();
  const index = createLatestReadingIndex(call, 5_000);

  const first = index.read();
  (await next("get_session")).answer({ simulation_time: C1 });
  (await next("query_sensor_data")).answer({ through: C1, events: [reading(1, door, "2025-02-15T09:00:00+00:00")], has_more: false });
  (await next("get_session")).answer({ simulation_time: C1 });
  await first;

  // Request B asks for the clock while it still reads C1.
  const late = index.read();
  const lateSession = await next("get_session");

  // Meanwhile the clock advances and a warm-up folds part of the C2 catch-up.
  index.warm();
  (await next("get_session")).answer({ simulation_time: C2 });
  (await next("query_sensor_data")).answer({
    through: C2, events: [reading(2, windowSensor, "2025-02-15T09:35:00+00:00")], has_more: true, next_after_sequence: 2,
  });
  const heldPage = await next("query_sensor_data");

  lateSession.answer({ simulation_time: C1 });
  let settled: Awaited<typeof late> | undefined;
  void late.then((value) => { settled = value; });
  await new Promise((resolve) => setTimeout(resolve, 10));
  if (settled) {
    expect(settled.simulationTime === C1 && settled.readings.some((item) => item.sensor_uri === windowSensor)).toBe(false);
  }

  heldPage.answer({ through: C2, events: [], has_more: false });
  for (;;) {
    const session = await next("get_session").catch(() => undefined);
    if (!session) break;
    session.answer({ simulation_time: C2 });
  }
  const result = await late;
  expect(result.simulationTime).toBe(C2);
  expect(result.readings.map((item) => item.sensor_uri)).toEqual([door, windowSensor]);
});
