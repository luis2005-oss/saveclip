import { createYoutubeDirectResolver, extractYoutubeId } from '../YoutubeDirectResolver';

describe('YoutubeDirectResolver', () => {
  it('extrae el ID de enlaces watch, shorts, live y youtu.be', () => {
    expect(extractYoutubeId('https://www.youtube.com/watch?v=wJnBTPUQS5A')).toBe('wJnBTPUQS5A');
    expect(extractYoutubeId('https://youtu.be/wJnBTPUQS5A?si=abc')).toBe('wJnBTPUQS5A');
    expect(extractYoutubeId('https://youtube.com/shorts/wJnBTPUQS5A')).toBe('wJnBTPUQS5A');
    expect(extractYoutubeId('https://m.youtube.com/live/wJnBTPUQS5A')).toBe('wJnBTPUQS5A');
    expect(extractYoutubeId('https://www.tiktok.com/@u/video/123')).toBeNull();
  });

  it('resuelve video y audio directos respetando el tope del plan Free', async () => {
    const fetchMock = jest.fn(async () => ({
      ok: true,
      json: async () => ({
        playabilityStatus: { status: 'OK' },
        videoDetails: {
          videoId: 'wJnBTPUQS5A',
          title: 'Demo YT',
          lengthSeconds: '95',
          thumbnail: { thumbnails: [{ url: 'https://i.ytimg.com/vi/wJnBTPUQS5A/hq.jpg', width: 480 }] },
        },
        streamingData: {
          formats: [
            {
              url: 'https://rr1.googlevideo.com/videoplayback?itag=18',
              mimeType: 'video/mp4; codecs="avc1.42001E, mp4a.40.2"',
              height: 360,
              bitrate: 500000,
              contentLength: '1200000',
            },
            {
              url: 'https://rr1.googlevideo.com/videoplayback?itag=22',
              mimeType: 'video/mp4; codecs="avc1.64001F, mp4a.40.2"',
              height: 1080,
              bitrate: 2500000,
              contentLength: '9200000',
            },
          ],
          adaptiveFormats: [
            {
              url: 'https://rr1.googlevideo.com/videoplayback?itag=140',
              mimeType: 'audio/mp4; codecs="mp4a.40.2"',
              bitrate: 129000,
              contentLength: '600000',
            },
          ],
        },
      }),
    })) as unknown as typeof fetch;

    const resolver = createYoutubeDirectResolver({
      fetchImpl: fetchMock,
      getLimits: () => ({ maxVideoHeight: 720, maxAudioBitrate: 192 }),
    });

    const result = await resolver.resolve({
      url: 'https://www.youtube.com/watch?v=wJnBTPUQS5A',
      platform: 'youtube',
    });

    expect(result.title).toBe('Demo YT');
    expect(result.formats).toHaveLength(2);
    expect(result.formats[0]).toMatchObject({ height: 360, mode: 'direct', hasAudio: true });
    expect(result.formats[1]).toMatchObject({ mediaType: 'audio', ext: 'm4a', mode: 'direct' });
    expect(result.lockedFormats).toEqual([
      expect.objectContaining({ height: 1080, mediaType: 'video' }),
    ]);
  });
});
