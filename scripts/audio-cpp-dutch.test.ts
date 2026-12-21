// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { Blob as NodeBlob } from 'node:buffer';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const page = readFileSync(path.resolve('scripts/audio-cpp-dutch.html'), 'utf8');
const markup = page.match(/<body>([\s\S]*?)<script>/)?.[1];
const script = page.match(/<script>([\s\S]*?)<\/script>/)?.[1];

describe('Dutch audio experiment', () => {
  const firstVoice = new Blob(['first'], { type: 'audio/wav' });
  const secondVoice = new Blob(['second'], { type: 'audio/wav' });
  const video = new Blob(['video'], { type: 'video/mp4' });
  let calls: Array<{ url: string; init: RequestInit }>;

  beforeEach(() => {
    if (!markup || !script) throw new Error('Experiment page is missing its markup or script.');
    document.body.innerHTML = markup;
    calls = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      const payload = calls.filter((call) => call.url === '/speak').length === 1 ? firstVoice : secondVoice;
      return {
        ok: true,
        blob: async () => url === '/flashhead' ? video : payload,
        json: async () => ({ text: 'Sodalis is een naam.' })
      };
    }));
    const NativeURL = URL;
    vi.stubGlobal('URL', class extends NativeURL {
      static createObjectURL = vi.fn(() => 'blob:example');
      static revokeObjectURL = vi.fn();
    });
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
    new Function(script)();
  });

  it('retains existing text while recording and only replaces it after transcription succeeds', async () => {
    vi.stubGlobal('Blob', NodeBlob);
    vi.stubGlobal('navigator', { mediaDevices: {
      getUserMedia: async () => ({ getTracks: () => [{ stop: vi.fn() }] })
    } });
    vi.stubGlobal('MediaRecorder', class {
      state = 'inactive';
      ondataavailable?: (event: { data: NodeBlob }) => void;
      onstop?: () => void;
      start() { this.state = 'recording'; }
      stop() {
        this.state = 'inactive';
        this.ondataavailable?.({ data: new NodeBlob(['recording']) });
        this.onstop?.();
      }
    });
    vi.stubGlobal('AudioContext', class {
      async decodeAudioData() { return { sampleRate: 16000, getChannelData: () => new Float32Array(8) }; }
      async close() {}
    });
    const text = document.querySelector<HTMLTextAreaElement>('#transcript')!;
    const record = document.querySelector<HTMLButtonElement>('#record')!;
    text.value = 'Keep this until transcription succeeds.';
    record.click();
    await vi.waitFor(() => expect(record.textContent).toBe('Stop recording'));
    expect(text.value).toBe('Keep this until transcription succeeds.');
    record.click();
    await vi.waitFor(() => expect(text.value).toBe('Sodalis is een naam.'));
    expect(calls.map(({ url }) => url)).toEqual(['/transcribe']);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('reuses editable text for multiple voices without another transcription', async () => {
    const text = document.querySelector<HTMLTextAreaElement>('#transcript')!;
    const voice = document.querySelector<HTMLSelectElement>('#voice')!;
    const speak = document.querySelector<HTMLButtonElement>('#speak')!;
    text.value = 'Sodalis is een naam.';
    speak.click();
    await vi.waitFor(() => expect(speak.disabled).toBe(false));

    voice.value = 'Thijs';
    speak.click();
    await vi.waitFor(() => expect(calls).toHaveLength(2));
    await vi.waitFor(() => expect(speak.disabled).toBe(false));

    expect(calls.map(({ url, init }) => [url, JSON.parse(String(init.body))])).toEqual([
      ['/speak', { text: 'Sodalis is een naam.', voice: 'Eva' }],
      ['/speak', { text: 'Sodalis is een naam.', voice: 'Thijs' }]
    ]);
    expect(text.value).toBe('Sodalis is een naam.');
  });

  it('animates the latest generated speech without replacing the text', async () => {
    const text = document.querySelector<HTMLTextAreaElement>('#transcript')!;
    const speak = document.querySelector<HTMLButtonElement>('#speak')!;
    const render = document.querySelector<HTMLButtonElement>('#render')!;
    text.value = 'Hallo!';
    expect(render.disabled).toBe(true);
    speak.click();
    await vi.waitFor(() => expect(render.disabled).toBe(false));
    render.click();
    await vi.waitFor(() => expect(calls).toHaveLength(2));
    await vi.waitFor(() => expect(document.querySelector<HTMLVideoElement>('#video')!.hidden).toBe(false));
    expect(calls[1].url).toBe('/flashhead');
    expect(calls[1].init.body).toBe(firstVoice);
    expect(text.value).toBe('Hallo!');
  });
});
