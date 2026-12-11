export const PCM_24000_MIME_TYPE =
  "audio/pcm;rate=24000;bits=16;channels=1;endianness=little";

export async function* readPcmStream(
  response: Response,
  signal: AbortSignal,
  provider: string,
): AsyncIterable<Uint8Array> {
  if (!response.body) throw new Error(`${provider} returned no audio stream.`);
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().startsWith("audio/pcm")) {
    throw new Error(`${provider} returned an unsupported audio format.`);
  }

  const reader = response.body.getReader();
  let pendingByte: number | undefined;
  let receivedBytes = 0;
  const onAbort = () => {
    reader.cancel(signal.reason).catch(() => undefined);
  };
  signal.addEventListener("abort", onAbort, { once: true });
  try {
    while (true) {
      signal.throwIfAborted();
      const { done, value } = await reader.read();
      signal.throwIfAborted();
      if (done) break;
      receivedBytes += value.byteLength;
      const chunk = new Uint8Array(value.byteLength + (pendingByte === undefined ? 0 : 1));
      if (pendingByte !== undefined) chunk[0] = pendingByte;
      chunk.set(value, pendingByte === undefined ? 0 : 1);
      const alignedLength = chunk.byteLength - (chunk.byteLength % 2);
      if (alignedLength) yield chunk.subarray(0, alignedLength);
      pendingByte = alignedLength < chunk.byteLength ? chunk[chunk.byteLength - 1] : undefined;
    }
    if (!receivedBytes) throw new Error(`${provider} returned empty audio.`);
    if (pendingByte !== undefined) throw new Error(`${provider} returned incomplete PCM audio.`);
  } catch (error) {
    if (signal.aborted) {
      throw signal.reason ?? new DOMException(`${provider} synthesis was cancelled.`, "AbortError");
    }
    throw error;
  } finally {
    signal.removeEventListener("abort", onAbort);
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}
