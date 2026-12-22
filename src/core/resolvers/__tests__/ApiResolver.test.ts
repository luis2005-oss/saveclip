import { AppError } from '../../api/errors';
import { createHttpClient } from '../../api/httpClient';
import { createApiResolver } from '../ApiResolver';

describe('ApiResolver', () => {
  it('accepts a result containing only locked premium formats', async () => {
    const client = createHttpClient('https://resolver.example.com');
    const lockedFormats = [
      { id: 'h720', mediaType: 'video', height: 720, quality: '720p', sizeBytes: null },
    ];
    client.defaults.adapter = async (config) => ({
      data: {
        id: 'test',
        platform: 'youtube',
        title: 'Video',
        formats: [],
        lockedFormats,
      },
      status: 200,
      statusText: 'OK',
      headers: {},
      config,
    });
    const resolver = createApiResolver({
      baseURL: 'https://resolver.example.com',
      client,
      getAuthorization: async () => ({ Authorization: 'Bearer test-device' }),
    });

    await expect(
      resolver.resolve({ url: 'https://www.youtube.com/watch?v=test', platform: 'youtube' }),
    ).resolves.toMatchObject({ formats: [], lockedFormats });
  });

  it('does not retry a failed resolve automatically', async () => {
    const client = createHttpClient('https://resolver.example.com');
    const post = jest.spyOn(client, 'post').mockRejectedValue(new AppError('NO_NETWORK'));
    const resolver = createApiResolver({
      baseURL: 'https://resolver.example.com',
      client,
      getAuthorization: async () => ({ Authorization: 'Bearer test-device' }),
    });

    await expect(
      resolver.resolve({ url: 'https://www.youtube.com/watch?v=test', platform: 'youtube' }),
    ).rejects.toMatchObject({ code: 'NO_NETWORK' });
    expect(post).toHaveBeenCalledTimes(1);
  });

  it('caches successful resolve results by URL within TTL', async () => {
    const client = createHttpClient('https://resolver.example.com');
    const post = jest.spyOn(client, 'post').mockResolvedValue({
      data: {
        id: 'cached-1',
        platform: 'youtube',
        title: 'Cached',
        formats: [
          {
            id: 'h360',
            mediaType: 'video',
            height: 360,
            quality: '360p',
            mime: 'video/mp4',
            hasAudio: true,
            url: 'https://cdn.example.com/v.mp4',
            mode: 'direct',
          },
        ],
      },
    });
    const resolver = createApiResolver({
      baseURL: 'https://resolver.example.com',
      client,
      getAuthorization: async () => ({ Authorization: 'Bearer test-device' }),
      cacheTtlMs: 60_000,
    });

    await resolver.resolve({ url: 'https://www.youtube.com/watch?v=cached', platform: 'youtube' });
    await resolver.resolve({ url: 'https://www.youtube.com/watch?v=cached', platform: 'youtube' });
    expect(post).toHaveBeenCalledTimes(1);
  });

  it('aborts immediately when AbortSignal is already aborted', async () => {
    const client = createHttpClient('https://resolver.example.com');
    const post = jest.spyOn(client, 'post');
    const resolver = createApiResolver({
      baseURL: 'https://resolver.example.com',
      client,
      getAuthorization: async () => ({ Authorization: 'Bearer test-device' }),
    });
    const controller = new AbortController();
    controller.abort();

    await expect(
      resolver.resolve({
        url: 'https://www.youtube.com/watch?v=abort',
        platform: 'youtube',
        signal: controller.signal,
      }),
    ).rejects.toMatchObject({ code: 'CANCELLED' });
    expect(post).not.toHaveBeenCalled();
  });
});
