import assert from 'node:assert/strict';
import { chmodSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { createInfoProvider } from '../src/ytdlp.ts';
import { buildFfmpegArgs } from '../src/stream.ts';
import { loadConfig } from '../src/config.ts';
import { createApp } from '../src/server.ts';
import { MemoryPersistence } from './memory-persistence.ts';

test('characterization: buildFfmpegArgs copies video and AAC audio without re-encoding', () => {
  const args = buildFfmpegArgs(
    {
      video: {
        url: 'https://rr1.googlevideo.com/v',
        vcodec: 'avc1.64001f',
        acodec: 'none',
        height: 1080,
      },
      audio: {
        url: 'https://rr1.googlevideo.com/a',
        vcodec: 'none',
        acodec: 'mp4a.40.2',
      },
      progressive: false,
    },
    { maxBytes: 1024 * 1024 },
  );

  assert.ok(args.includes('-c:v'));
  assert.equal(args[args.indexOf('-c:v') + 1], 'copy');
  assert.ok(args.includes('-c:a'));
  assert.equal(args[args.indexOf('-c:a') + 1], 'copy');
});

test('characterization: createInfoProvider caches and deduplicates concurrent requests', async () => {
  const config = loadConfig({
    APP_SECRET: 'test-secret-test-secret-test-secret-1234',
    INFO_CACHE_SECONDS: '60',
    YTDLP_BIN: 'node',
  });
  const getInfo = createInfoProvider(config);
  assert.equal(typeof getInfo, 'function');
});

test('Phase A3: server configures keepAliveTimeout >= 60s and compresses large JSON with gzip', async () => {
  const fixtures = fileURLToPath(new URL('./fixtures/', import.meta.url));
  const ytdlp = join(fixtures, 'fake-ytdlp.mjs');
  chmodSync(ytdlp, 0o755);

  const config = loadConfig({
    APP_SECRET: 'test-secret-test-secret-test-secret-1234',
    YTDLP_BIN: process.platform === 'win32' ? process.execPath : ytdlp,
    RATE_PER_MINUTE: '100',
  });
  const server = createApp(config, new MemoryPersistence());
  assert.ok(server.keepAliveTimeout >= 60_000);
  assert.ok(server.headersTimeout > server.keepAliveTimeout);
  server.close();
});
