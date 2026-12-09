import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ensureAsset } from "./local-speech.js";

describe("local speech model installation", () => {
  const directories: string[] = [];
  afterEach(async () => {
    vi.unstubAllGlobals();
    await Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
  });

  it("downloads and verifies a missing model, then reuses it without a request", async () => {
    const directory = await mkdtemp(join(tmpdir(), "sodalis-speech-"));
    directories.push(directory);
    const bytes = Buffer.from("model data");
    const hash = createHash("sha256").update(bytes).digest("hex");
    const fetcher = vi.fn(async () => new Response(bytes));
    vi.stubGlobal("fetch", fetcher);
    await ensureAsset(directory, "https://example.test", "model.bin", hash);
    await ensureAsset(directory, "https://example.test", "model.bin", hash);
    expect(await readFile(join(directory, "model.bin"))).toEqual(bytes);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("rejects corrupt downloads and does not overwrite existing corrupt files", async () => {
    const directory = await mkdtemp(join(tmpdir(), "sodalis-speech-"));
    directories.push(directory);
    vi.stubGlobal("fetch", vi.fn(async () => new Response("wrong")));
    const hash = createHash("sha256").update("expected").digest("hex");
    await expect(ensureAsset(directory, "https://example.test", "model.bin", hash)).rejects.toThrow("Checksum mismatch");
    await writeFile(join(directory, "model.bin"), "existing");
    await expect(ensureAsset(directory, "https://example.test", "model.bin", hash)).rejects.toThrow("Checksum mismatch");
    expect(await readFile(join(directory, "model.bin"), "utf8")).toBe("existing");
  });
});
