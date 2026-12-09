import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { createReadStream, createWriteStream, existsSync, mkdirSync } from "node:fs";
import { rename, rm } from "node:fs/promises";
import { join, resolve, delimiter } from "node:path";
import { createServer } from "node:net";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { setTimeout as delay } from "node:timers/promises";

const root = resolve(import.meta.dirname, "..");
const data = join(root, "models", "local-speech");
const parakeet = join(data, "parakeet");
const pocket = join(data, "pocket");
const source = join(data, "pockettts.cpp");
const build = join(source, "build-sodalis");
const venv = join(data, "venv");
const python = process.platform === "win32"
  ? join(venv, "Scripts", "python.exe") : join(venv, "bin", "python");
const binaryName = process.platform === "win32" ? "tts-server.exe" : "tts-server";
const binaryPaths = [join(build, binaryName), join(build, "Release", binaryName)];
const pocketBinary = (): string | undefined => binaryPaths.find(existsSync);
const pocketRevision = "fab79722efc72f79d062de7a3a4472fc430a385d";
const parakeetUrl = "https://huggingface.co/csukuangfj/sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8/resolve/2bda32ec70b097a55adaa07d9a7173915b43cc78";
const pocketUrl = "https://huggingface.co/Serveurperso/pocket-tts-GGUF/resolve/b5a0115aee9658c110d747debb03edd548c4b9c7";

const assets = [
  [parakeet, parakeetUrl, "encoder.int8.onnx", "acfc2b4456377e15d04f0243af540b7fe7c992f8d898d751cf134c3a55fd2247"],
  [parakeet, parakeetUrl, "decoder.int8.onnx", "179e50c43d1a9de79c8a24149a2f9bac6eb5981823f2a2ed88d655b24248db4e"],
  [parakeet, parakeetUrl, "joiner.int8.onnx", "3164c13fc2821009440d20fcb5fdc78bff28b4db2f8d0f0b329101719c0948b3"],
  [parakeet, parakeetUrl, "tokens.txt", "d58544679ea4bc6ac563d1f545eb7d474bd6cfa467f0a6e2c1dc1c7d37e3c35d"],
  [pocket, pocketUrl, "pocket-tts-dutch-Q8_0.gguf", "bc7a0f5817dd057751f7603a10cf242836d396509ca06513f1a3cb47c58922c7"],
  [pocket, pocketUrl, "pocket-tts-dutch-voices.gguf", "d903791fe05eda8e2cd655ae9dddd7f29ac97a10c7b0cb2387a61854626bd3ea"],
] as const;

function run(command: string, args: readonly string[], cwd = root): void {
  const result = spawnSync(command, args, { cwd, stdio: "inherit" });
  if (result.error) throw new Error(`Could not run ${command}.`, { cause: result.error });
  if (result.status !== 0) throw new Error(`${command} failed with status ${result.status}.`);
}

function available(command: string, args: readonly string[]): boolean {
  return spawnSync(command, args, { stdio: "ignore" }).status === 0;
}

async function checksum(path: string): Promise<string> {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest("hex");
}

export async function ensureAsset(directory: string, url: string, name: string, sha256: string): Promise<void> {
  mkdirSync(directory, { recursive: true });
  const destination = join(directory, name);
  if (existsSync(destination)) {
    if (await checksum(destination) !== sha256) {
      throw new Error(`Checksum mismatch for ${destination}; remove or replace that file before retrying.`);
    }
    return;
  }
  const temporary = `${destination}.${process.pid}.part`;
  try {
    console.log(`Downloading ${name}...`);
    const response = await fetch(`${url}/${name}`);
    if (!response.ok || !response.body) throw new Error(`Download of ${name} failed: HTTP ${response.status}.`);
    await pipeline(Readable.from(response.body), createWriteStream(temporary, { flags: "wx" }));
    if (await checksum(temporary) !== sha256) throw new Error(`Checksum mismatch for downloaded ${name}.`);
    await rename(temporary, destination);
  } finally {
    await rm(temporary, { force: true });
  }
}

async function prepare(): Promise<void> {
  if (process.platform !== "darwin" && process.platform !== "win32" && process.platform !== "linux") {
    throw new Error("Local speech supports macOS, Windows and Linux.");
  }
  for (const [command, args] of [
    ["git", ["--version"]], ["cmake", ["--version"]], ["ffmpeg", ["-version"]],
  ] as const) {
    if (!available(command, args)) {
      throw new Error(`Install ${command} and make it available on PATH; see docs/development-stack.md.`);
    }
  }
  mkdirSync(data, { recursive: true });
  if (!existsSync(python)) {
    const candidates = process.platform === "win32"
      ? [["py", "-3.12"], ["python", ""]] : [["python3.12", ""], ["python3", ""]];
    const check = "import sys; sys.exit(0 if sys.version_info[:2] == (3, 12) else 1)";
    const found = candidates.find(([cmd, arg]) => available(cmd, [...(arg ? [arg] : []), "-c", check]));
    if (!found) throw new Error("Install Python 3.12 and make it available on PATH.");
    run(found[0], [...(found[1] ? [found[1]] : []), "-m", "venv", venv]);
  }
  if (!available(python, ["-c", "import numpy, sherpa_onnx; assert sherpa_onnx.__version__ == '1.13.8'"])) {
    run(python, ["-m", "pip", "install", "-r", join(root, "services", "parakeet-tdt", "requirements.txt")]);
  }
  if (!pocketBinary()) {
    if (!existsSync(source)) {
      run("git", ["clone", "--no-checkout", "https://github.com/ServeurpersoCom/pockettts.cpp.git", source]);
    }
    run("git", ["checkout", "--detach", pocketRevision], source);
    run("git", ["submodule", "update", "--init", "--recursive"], source);
    run("cmake", ["-S", source, "-B", build, "-DCMAKE_BUILD_TYPE=Release",
      `-DGGML_METAL=${process.platform === "darwin" ? "ON" : "OFF"}`]);
    run("cmake", ["--build", build, "--config", "Release", "--target", "tts-server", "--parallel", "2"]);
    if (!pocketBinary()) throw new Error(`Pocket TTS build did not produce ${binaryName}.`);
  }
  for (const [directory, url, name, sha256] of assets) await ensureAsset(directory, url, name, sha256);
}

async function checkPorts(): Promise<void> {
  for (const port of [8092, 8093, 8094, 3001]) {
    await new Promise<void>((resolvePort, reject) => {
      const server = createServer();
      server.once("error", (error) => reject(new Error(`Local speech port ${port} is unavailable.`, { cause: error })));
      server.listen(port, "127.0.0.1", () => server.close((error) => error ? reject(error) : resolvePort()));
    });
  }
}

async function waitReady(
  children: readonly ChildProcess[], errors: ReadonlyMap<ChildProcess, Error>, url: string, name: string,
): Promise<void> {
  for (let attempt = 0; attempt < 180; attempt++) {
    for (const child of children) {
      const error = errors.get(child);
      if (error) throw new Error("A local speech process failed to start.", { cause: error });
      if (child.exitCode !== null || child.signalCode !== null) {
        throw new Error(`A local speech process exited before ${name} became ready.`);
      }
    }
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(1000) });
      if (response.ok) return;
    } catch (error) {
      if (!(error instanceof TypeError) && !(error instanceof DOMException)) throw error;
    }
    await delay(1000);
  }
  throw new Error(`${name} did not become ready at ${url}.`);
}

async function main(): Promise<void> {
  await checkPorts();
  await prepare();
  await checkPorts();
  const children: ChildProcess[] = [];
  const errors = new Map<ChildProcess, Error>();
  const start = (command: string, args: readonly string[], env: NodeJS.ProcessEnv): ChildProcess => {
    const child = spawn(command, args, { cwd: root, env: { ...process.env, ...env }, stdio: "inherit" });
    child.on("error", (error) => errors.set(child, error));
    children.push(child);
    return child;
  };
  const stop = (): void => {
    for (const child of children) if (child.exitCode === null && child.signalCode === null) child.kill();
  };
  const key = randomBytes(32).toString("hex");
  process.once("SIGINT", () => { stop(); process.exitCode = 0; });
  process.once("SIGTERM", () => { stop(); process.exitCode = 0; });
  try {
    start(python, [join(root, "services", "parakeet-tdt", "main.py")], {
      PARAKEET_MODEL_DIR: parakeet, PARAKEET_HOST: "127.0.0.1", PARAKEET_PORT: "8092",
      PYTHONPATH: [join(root, "services", "speech-http"), process.env.PYTHONPATH].filter(Boolean).join(delimiter),
    });
    await waitReady(children, errors, "http://127.0.0.1:8092/healthz", "Parakeet");
    const binary = pocketBinary();
    if (!binary) throw new Error("Pocket TTS executable is missing after installation.");
    start(binary, [
      "--model", join(pocket, "pocket-tts-dutch-Q8_0.gguf"),
      "--voices", join(pocket, "pocket-tts-dutch-voices.gguf"),
      "--voice", "alba", "--host", "127.0.0.1", "--port", "8093",
    ], {});
    await waitReady(children, errors, "http://127.0.0.1:8093/health", "Pocket TTS");
    start(process.execPath, ["--import", "tsx", "apps/server/src/speech/pocketTtsHostMain.ts"], {
      HOST: "127.0.0.1", PORT: "8094", POCKET_TTS_NATIVE_URL: "http://127.0.0.1:8093",
      POCKET_TTS_API_KEY: key, POCKET_TTS_VOICE: "alba", POCKET_TTS_REFERENCE_WAV: "",
    });
    await waitReady(children, errors, "http://127.0.0.1:8094/readyz", "Pocket TTS wrapper");
    start(process.execPath, ["--import", "tsx", "apps/server/src/speech/main.ts"], {
      HOST: "127.0.0.1", PORT: "3001", STT_PROVIDER: "parakeet-tdt",
      PARAKEET_TDT_URL: "http://127.0.0.1:8092", TTS_PROVIDER: "pocket-http",
      POCKET_TTS_URL: "http://127.0.0.1:8094", POCKET_TTS_API_KEY: key, POCKET_TTS_VOICE: "alba",
    });
    await waitReady(children, errors, "http://127.0.0.1:3001/readyz", "Sodalis speech API");
    console.log("Local Parakeet and Pocket TTS are ready at http://127.0.0.1:3001. Press Ctrl+C to stop.");
    await Promise.race(children.map((child) => new Promise<void>((resolveExit, reject) => {
      const error = errors.get(child);
      if (error) { reject(error); return; }
      if (child.exitCode !== null || child.signalCode !== null) {
        reject(new Error("A local speech process exited unexpectedly."));
        return;
      }
      child.once("error", reject);
      child.once("exit", (code) => {
        if (code === 0 || process.exitCode === 0) resolveExit();
        else reject(new Error(`A local speech process exited with status ${code}.`));
      });
    })));
  } finally {
    stop();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) {
  void main().catch((error: unknown) => { console.error(error); process.exitCode = 1; });
}
