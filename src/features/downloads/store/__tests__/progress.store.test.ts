import AsyncStorage from '@react-native-async-storage/async-storage';

import { createProgressEmitter } from '../../services/progressEmitter';
import { useDownloadProgressStore } from '../progress.store';

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => undefined),
  removeItem: jest.fn(async () => undefined),
}));

describe('progressEmitter + progress.store', () => {
  beforeEach(async () => {
    useDownloadProgressStore.setState({ byId: {} });
    await Promise.resolve();
    jest.clearAllMocks();
  });

  it('emits throttled progress (~4/s) without writing to AsyncStorage', () => {
    const setItemSpy = jest.spyOn(AsyncStorage, 'setItem');
    const emitter = createProgressEmitter();
    const nowSpy = jest.spyOn(Date, 'now');

    nowSpy.mockReturnValue(1000);
    emitter.emit('dl-1', {
      totalBytesWritten: 250,
      totalBytesExpectedToWrite: 1000,
      fallbackSizeBytes: 1000,
      onLimitExceeded: jest.fn(),
    });
    expect(useDownloadProgressStore.getState().byId['dl-1']?.progress).toBe(0.25);

    // Within 250ms throttle window -> skipped
    nowSpy.mockReturnValue(1100);
    emitter.emit('dl-1', {
      totalBytesWritten: 500,
      totalBytesExpectedToWrite: 1000,
      fallbackSizeBytes: 1000,
      onLimitExceeded: jest.fn(),
    });
    expect(useDownloadProgressStore.getState().byId['dl-1']?.progress).toBe(0.25);

    // After 250ms -> updated
    nowSpy.mockReturnValue(1300);
    emitter.emit('dl-1', {
      totalBytesWritten: 750,
      totalBytesExpectedToWrite: 1000,
      fallbackSizeBytes: 1000,
      onLimitExceeded: jest.fn(),
    });
    expect(useDownloadProgressStore.getState().byId['dl-1']?.progress).toBe(0.75);
    expect(setItemSpy).not.toHaveBeenCalled();

    emitter.reset('dl-1');
    expect(useDownloadProgressStore.getState().byId['dl-1']).toBeUndefined();
    nowSpy.mockRestore();
  });
});
