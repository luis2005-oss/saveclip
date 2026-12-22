import assert from 'node:assert/strict';
import test from 'node:test';

import {
  expandTikTokShortUrl,
  isTikTokLoginOrPhoto,
  isTikTokShortUrl,
  isTikTokUrl,
  resolveTikTokFallback,
  tikwmToYtdlpInfo,
} from '../src/tiktokFallback.ts';

test('tiktokFallback: detecta URLs cortas y de login/photo de TikTok', () => {
  assert.equal(isTikTokUrl('https://vm.tiktok.com/ZM12345/'), true);
  assert.equal(isTikTokUrl('https://www.youtube.com/watch?v=123'), false);
  assert.equal(isTikTokShortUrl('https://vm.tiktok.com/ZM12345/'), true);
  assert.equal(isTikTokShortUrl('https://vt.tiktok.com/ZS12345/'), true);
  assert.equal(isTikTokShortUrl('https://www.tiktok.com/t/ZP12345/'), true);
  assert.equal(isTikTokShortUrl('https://www.tiktok.com/@user/video/123'), false);
  assert.equal(isTikTokLoginOrPhoto('https://www.tiktok.com/login'), true);
  assert.equal(isTikTokLoginOrPhoto('https://www.tiktok.com/@user/photo/123456'), true);
  assert.equal(isTikTokLoginOrPhoto('https://www.tiktok.com/@user/video/123456'), false);
});

test('tiktokFallback: expandTikTokShortUrl sigue redirecciones seguras de TikTok y bloquea SSRF', async () => {
  const expanded = await expandTikTokShortUrl('https://vm.tiktok.com/ZM12345/', (async () =>
    new Response(null, {
      status: 302,
      headers: { location: 'https://www.tiktok.com/@demo/video/7701156096676826374' },
    })) as typeof fetch);
  assert.equal(expanded, 'https://www.tiktok.com/@demo/video/7701156096676826374');

  const blocked = await expandTikTokShortUrl('https://vm.tiktok.com/ZM12345/', (async () =>
    new Response(null, {
      status: 302,
      headers: { location: 'http://127.0.0.1:8080/internal' },
    })) as typeof fetch);
  assert.equal(blocked, 'https://vm.tiktok.com/ZM12345/');
});

test('tiktokFallback: tikwmToYtdlpInfo convierte video HD/SD, audio e imágenes rechazando URLs inseguras', () => {
  const info = tikwmToYtdlpInfo({
    code: 0,
    data: {
      id: '7701156096676826374',
      title: 'Clip de prueba',
      duration: 24,
      cover: 'https://p16-sign.tiktokcdn.com/cover.jpg',
      hdplay: 'https://v16-webapp.tiktokcdn.com/hd.mp4',
      play: 'https://v16-webapp.tiktokcdn.com/sd.mp4',
      music: 'https://sf16-ies-music.tiktokcdn.com/audio.mp3',
      images: ['https://p16-sign.tiktokcdn.com/slide1.jpg', 'http://10.0.0.1/bad.jpg'],
    },
  });

  assert.ok(info);
  assert.equal(info.id, '7701156096676826374');
  assert.equal(info.title, 'Clip de prueba');
  assert.equal(info.formats?.length, 4);
  assert.equal(info.formats?.[0]?.height, 1080);
  assert.equal(info.formats?.[2]?.ext, 'mp3');
  assert.equal(info.formats?.[3]?.ext, 'jpg');
});

test('tiktokFallback: resolveTikTokFallback devuelve null si el API falla o responde error', async () => {
  const failed = await resolveTikTokFallback('https://vm.tiktok.com/ZM12345/', (async () =>
    new Response('error', { status: 502 })) as typeof fetch);
  assert.equal(failed, null);
});
