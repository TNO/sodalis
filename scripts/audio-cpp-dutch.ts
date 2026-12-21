import { execFile, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const experiment = path.join(root, 'models/audio-cpp-experiment');
const binary = path.join(experiment, 'prebuilt/audiocpp_server');
const phonon = path.join(experiment, 'experiment-models/phonon');
const cohere = path.join(experiment, 'experiment-models/cohere/cohere-nano-q8.gguf');
const flashhead = path.join(experiment, 'experiment-models/flashhead/SoulX-FlashHead-Lite-Q8_0.gguf');
const portrait = path.join(experiment, 'experiment-models/flashhead/mira.png');
const cli = path.join(experiment, 'prebuilt/audiocpp_cli');
const execFileAsync = promisify(execFile);
const html = readFileSync(path.join(root, 'scripts/audio-cpp-dutch.html'));
const port = 43167;
const host = `127.0.0.1:${port}`;
const voices = new Set(['Eva', 'Ingrid', 'Annemiek', 'Thijs', 'Rutger', 'Maarten']);
const maxBytes = 8 * 1024 * 1024;
for (const file of [binary, cohere, path.join(phonon, 'model.safetensors'), path.join(phonon, 'config.json'), path.join(phonon, 'tokenizer.model')]) {
  if (!existsSync(file)) throw new Error(`Missing experiment file: ${file}`);
}

const temp = mkdtempSync(path.join(os.tmpdir(), 'sodalis-audio-cpp-'));
const socket = path.join(temp, 'server.sock');
const config = path.join(temp, 'server.json');
writeFileSync(config, JSON.stringify({
  host: `unix:${socket}`,
  backend: 'metal',
  threads: 4,
  lazy_load: true,
  max_loaded_models: 2,
  log_request_body: false,
  max_request_body_bytes: maxBytes + 4096,
  models: [
    { id: 'dutch-asr', family: 'cohere_asr2', path: cohere, task: 'asr', mode: 'offline' },
    { id: 'dutch-tts', family: 'gradium_phonon', path: phonon, task: 'tts', mode: 'offline' }
  ]
}), { mode: 0o600 });

const child = spawn(binary, ['--config', config, '--no-ui'], { stdio: ['ignore', 'ignore', 'inherit'] });
let shuttingDown = false;
let childExited = false;
let web: http.Server | undefined;
let activeRender: AbortController | undefined;
const message = (error: unknown) => error instanceof Error ? error.message : String(error);
function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  activeRender?.abort();
  web?.close();
  if (!childExited) child.kill('SIGTERM');
  else rmSync(temp, { recursive: true, force: true });
}
child.on('error', (error) => {
  console.error(`audio.cpp could not start: ${error.message}`);
  childExited = true;
  shutdown();
  process.exitCode = 1;
});
child.on('exit', (code, signal) => {
  childExited = true;
  if (!shuttingDown) {
    console.error(`audio.cpp stopped unexpectedly (${signal ?? code}).`);
    process.exitCode = 1;
    shutdown();
  }
  rmSync(temp, { recursive: true, force: true });
});
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

function upstream(route: string, body?: Buffer, contentType?: string): Promise<{ status: number; type: string; body: Buffer }> {
  return new Promise((resolve, reject) => {
    const request = http.request({
      socketPath: socket, path: route, method: body ? 'POST' : 'GET',
      headers: body ? { 'content-type': contentType ?? 'application/octet-stream', 'content-length': body.length } : {}
    }, (response) => {
      const chunks: Buffer[] = [];
      response.on('data', (chunk) => chunks.push(chunk));
      response.on('end', () => resolve({
        status: response.statusCode ?? 500,
        type: response.headers['content-type'] ?? 'application/octet-stream',
        body: Buffer.concat(chunks)
      }));
      response.on('error', reject);
    });
    request.on('error', reject);
    request.end(body);
  });
}

async function readBody(request: http.IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > maxBytes) throw new Error('Recording is too large; please keep it under 30 seconds.');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

function isWav(wav: Buffer): boolean {
  return wav.length >= 44 && wav.toString('ascii', 0, 4) === 'RIFF' && wav.toString('ascii', 8, 12) === 'WAVE';
}

async function renderVideo(wav: Buffer, signal: AbortSignal): Promise<Buffer> {
  for (const file of [cli, flashhead, portrait]) {
    if (!existsSync(file)) throw new Error(`FlashHead experiment file is missing: ${file}`);
  }
  const job = mkdtempSync(path.join(temp, 'render-'));
  const audio = path.join(job, 'speech.wav');
  const video = path.join(job, 'video.mp4');
  try {
    await writeFile(audio, wav, { mode: 0o600, signal });
    const { stdout } = await execFileAsync('ffprobe', [
      '-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', audio
    ], { signal });
    const duration = Number(stdout.trim());
    if (!Number.isFinite(duration) || duration <= 0) throw new Error('Could not determine speech duration.');

    await execFileAsync(cli, [
      '--family', 'soulx_flashhead', '--task', 'gen', '--model', flashhead,
      '--backend', 'metal', '--threads', '4', '--audio', audio,
      '--request-option', `reference_image_file=${portrait}`,
      '--request-option', 'height=512', '--request-option', 'width=512',
      '--out-dir', job
    ], { signal, maxBuffer: 4 * 1024 * 1024 });

    const files = (await readdir(job)).filter((name) => /^soulx_flashhead_video_\d+\.json$/.test(name))
      .sort((a, b) => Number(a.match(/\d+/)?.[0]) - Number(b.match(/\d+/)?.[0]));
    if (!files.length) throw new Error('FlashHead produced no video frames.');
    type Artifact = { meta: { width: string; height: string; fps: string; frames: string; format: string }; payload_hex: string };
    const loadArtifact = async (file: string): Promise<Artifact> => JSON.parse(await readFile(path.join(job, file), 'utf8')) as Artifact;
    const first = await loadArtifact(files[0]);
    const { width, height, fps, format } = first.meta;
    const frameBytes = Number(width) * Number(height) * 3;
    const frameCount = Math.ceil(duration * Number(fps));
    if (format !== 'rgb24' || !Number.isSafeInteger(frameBytes) || frameBytes <= 0 ||
        !Number.isSafeInteger(frameCount) || frameCount <= 0) {
      throw new Error('Invalid FlashHead video metadata.');
    }

    async function* frames() {
      let remaining = frameCount;
      for (const [index, file] of files.entries()) {
        if (remaining <= 0) break;
        const artifact = index === 0 ? first : await loadArtifact(file);
        const meta = artifact.meta;
        const count = Number(meta.frames);
        if (meta.width !== width || meta.height !== height || meta.fps !== fps || meta.format !== format ||
            !Number.isSafeInteger(count) || count <= 0 ||
            artifact.payload_hex.length !== count * frameBytes * 2 || !/^[\da-f]+$/i.test(artifact.payload_hex)) {
          throw new Error('Invalid or inconsistent FlashHead video frames.');
        }
        const used = Math.min(remaining, count);
        yield Buffer.from(artifact.payload_hex.slice(0, used * frameBytes * 2), 'hex');
        remaining -= used;
      }
      if (remaining > 0) throw new Error('FlashHead produced fewer frames than the speech requires.');
    }
    const encoder = spawn('ffmpeg', [
      '-v', 'error', '-y', '-f', 'rawvideo', '-pixel_format', 'rgb24',
      '-video_size', `${width}x${height}`, '-framerate', fps, '-i', 'pipe:0',
      '-i', audio, '-c:a', 'aac', '-c:v', 'libx264', '-crf', '18',
      '-pix_fmt', 'yuv420p', '-movflags', '+faststart', video
    ], { signal, stdio: ['pipe', 'ignore', 'pipe'] });
    let errors = '';
    encoder.stderr.on('data', (data: Buffer) => { errors = (errors + data.toString()).slice(-8192); });
    const exit = new Promise<void>((resolve, reject) => {
      encoder.once('error', reject);
      encoder.once('close', (code) => code === 0 ? resolve() : reject(new Error(`Video encoding failed: ${errors || code}`)));
    });
    try {
      await Promise.all([pipeline(Readable.from(frames()), encoder.stdin, { signal }), exit]);
    } catch (error) {
      encoder.kill();
      throw error;
    }
    return await readFile(video, { signal });
  } finally {
    rmSync(job, { recursive: true, force: true });
  }
}

async function handle(request: http.IncomingMessage, response: http.ServerResponse): Promise<void> {
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  if (request.headers.host !== host) {
    response.writeHead(403).end('Invalid host');
    return;
  }
  if (request.method === 'GET' && request.url === '/') {
    response.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Security-Policy': "default-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; media-src blob:; connect-src 'self'; frame-ancestors 'none'"
    }).end(html);
    return;
  }
  if (request.method !== 'POST' || request.headers.origin !== `http://${host}`) {
    response.writeHead(403).end('Requests must originate from the local experiment.');
    return;
  }
  if (request.url === '/stop') {
    response.writeHead(200).end('Experiment stopped.');
    shutdown();
    return;
  }
  let result;
  if (request.url === '/transcribe' && request.headers['content-type'] === 'audio/wav') {
    const wav = await readBody(request);
    if (!isWav(wav)) throw new Error('Expected WAV audio.');
    const boundary = `sodalis-${randomBytes(16).toString('hex')}`;
    const body = Buffer.concat([
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="model"\r\n\r\ndutch-asr\r\n--${boundary}\r\nContent-Disposition: form-data; name="language"\r\n\r\nnl\r\n--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="speech.wav"\r\nContent-Type: audio/wav\r\n\r\n`),
      wav,
      Buffer.from(`\r\n--${boundary}--\r\n`)
    ]);
    result = await upstream('/v1/audio/transcriptions', body, `multipart/form-data; boundary=${boundary}`);
  } else if (request.url === '/speak' && request.headers['content-type'] === 'application/json') {
    const data: unknown = JSON.parse((await readBody(request)).toString('utf8'));
    if (typeof data !== 'object' || data === null || !('text' in data) || !('voice' in data) ||
        typeof data.text !== 'string' || !data.text.trim() || data.text.length > 2000 ||
        typeof data.voice !== 'string' || !voices.has(data.voice)) {
      throw new Error('Invalid text or voice.');
    }
    result = await upstream('/v1/audio/speech', Buffer.from(JSON.stringify({
      model: 'dutch-tts', input: data.text, voice: data.voice, response_format: 'wav'
    })), 'application/json');
  } else if (request.url === '/flashhead' && request.headers['content-type'] === 'audio/wav') {
    if (activeRender) {
      response.writeHead(409).end('A video is already rendering.');
      return;
    }
    const controller = new AbortController();
    activeRender = controller;
    response.once('close', () => { if (!response.writableEnded) controller.abort(); });
    try {
      const wav = await readBody(request);
      if (!isWav(wav)) throw new Error('Expected WAV audio.');
      const video = await renderVideo(wav, controller.signal);
      response.writeHead(200, { 'Content-Type': 'video/mp4' }).end(video);
    } finally {
      activeRender = undefined;
    }
    return;
  } else {
    response.writeHead(404).end('Not found');
    return;
  }
  response.writeHead(result.status, { 'Content-Type': result.type }).end(result.body);
}

async function start() {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (childExited) return;
    try {
      const health = await upstream('/health');
      if (health.status === 200) break;
    } catch {
      // The child has not opened its socket yet.
    }
    if (attempt === 99) throw new Error('audio.cpp did not become ready.');
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  if (childExited) return;
  web = http.createServer((request, response) => {
    handle(request, response).catch((error) => {
      console.error(`Experiment request failed: ${message(error)}`);
      if (!response.headersSent) response.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
      response.end(message(error));
    });
  });
  web.on('error', (error) => {
    console.error(`Cannot start local experiment: ${error.message}`);
    process.exitCode = 1;
    shutdown();
  });
  web.listen(port, '127.0.0.1', () => console.log(`Dutch audio experiment: http://${host}`));
}
start().catch((error) => {
  console.error(message(error));
  process.exitCode = 1;
  shutdown();
});
