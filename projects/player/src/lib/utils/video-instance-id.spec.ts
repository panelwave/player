import { videoInstanceId } from './video-instance-id';

describe('videoInstanceId', () => {
  it('joins panel key and layer id with a character no Identifier contains', () => {
    expect(videoInstanceId('ch1-p001', 'layer-video')).toBe('ch1-p001/layer-video');
    expect(videoInstanceId('ch1-p001', 'layer-video')).not.toBe(videoInstanceId('ch1-p002', 'layer-video'));
  });

  it('keeps the layer id without a panel key', () => {
    expect(videoInstanceId('', 'v1')).toBe('v1');
    expect(videoInstanceId(null, 'v1')).toBe('v1');
    expect(videoInstanceId(undefined, 'v1')).toBe('v1');
  });
});
