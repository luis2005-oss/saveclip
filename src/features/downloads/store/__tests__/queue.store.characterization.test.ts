import AsyncStorage from '@react-native-async-storage/async-storage';

import { useQueueStore } from '../queue.store';
import type { QueueItem } from '../queue.store';

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => undefined),
  removeItem: jest.fn(async () => undefined),
}));

const sampleItem: QueueItem = {
  id: 'item-1',
  pageUrl: 'https://www.youtube.com/watch?v=abc123',
  platform: 'youtube',
  mediaType: 'video',
  title: 'Test Video',
  thumbnail: null,
  duration: 60,
  quality: '720p',
  height: 720,
  bitrate: null,
  sizeBytes: 1024,
  mime: 'video/mp4',
  ext: 'mp4',
  mode: 'proxy',
  sourceUrl: 'https://resolver.example.com/download?t=abc',
  tiktokGrant: null,
  albumName: 'SaveClip',
  status: 'queued',
  progress: 0,
  speed: 0,
  eta: null,
  tmpPath: null,
  resumeData: null,
  createdAt: 1000,
};

describe('queue.store characterization', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useQueueStore.setState({ items: [] });
  });

  it('adds, updates, and removes queue items', () => {
    useQueueStore.getState().add(sampleItem);
    expect(useQueueStore.getState().items).toHaveLength(1);

    useQueueStore.getState().update('item-1', { status: 'downloading' });
    expect(useQueueStore.getState().items[0]?.status).toBe('downloading');

    useQueueStore.getState().remove('item-1');
    expect(useQueueStore.getState().items).toHaveLength(0);
  });

  it('baseline: persists to AsyncStorage on status changes', () => {
    const setItemSpy = jest.spyOn(AsyncStorage, 'setItem');
    useQueueStore.getState().add(sampleItem);
    useQueueStore.getState().update('item-1', { status: 'downloading' });
    expect(setItemSpy.mock.calls.length).toBeGreaterThanOrEqual(2);
  });
});
