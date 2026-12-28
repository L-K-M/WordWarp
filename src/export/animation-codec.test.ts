import { decodeApng } from 'fast-png';
import { describe, expect, it } from 'vitest';

import { encodeApng, encodeGif } from './animation-codec';

const frame = (red: number, alpha = 255) => new Uint8Array([
  red, 0, 255 - red, alpha,
  0, 255, 0, 255,
  255, 255, 255, 255,
  0, 0, 0, 0,
]).buffer;

describe('animation codecs', () => {
  it('encodes a looping APNG with the PNG signature', () => {
    const bytes = encodeApng([frame(255), frame(0)], 2, 2, [80, 80]);
    expect([...bytes.slice(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
    expect(new TextDecoder().decode(bytes).includes('acTL')).toBe(true);
  });

  it('writes a complete APNG even when chunk headers outweigh the pixels', () => {
    const frames = [frame(255), frame(0, 80), frame(100, 0)];
    const bytes = encodeApng(frames, 2, 2, [80, 130, 90]);
    const decoded = decodeApng(bytes, { checkCrc: true });
    expect(decoded.numberOfPlays).toBe(0);
    expect(decoded.frames.map((f) => 1000 * f.delayNumber / f.delayDenominator)).toEqual([80, 130, 90]);
    expect(decoded.frames.map((f) => [...f.data])).toEqual(frames.map((f) => [...new Uint8Array(f)]));
  });

  it('retains all frames and delays in a one-pixel loop', () => {
    const frames = Array.from({ length: 24 }, (_, i) => new Uint8Array([i, 100, 0, 255]).buffer);
    const delays = frames.map((_, i) => i % 3 === 0 ? 84 : 83);
    const decoded = decodeApng(encodeApng(frames, 1, 1, delays), { checkCrc: true });
    expect(decoded.frames.map((f) => f.data[0])).toEqual(frames.map((_, i) => i));
    expect(decoded.frames.map((f) => f.delayNumber)).toEqual(delays);
  });

  it('encodes a transparent animated GIF', () => {
    const bytes = encodeGif([frame(255), frame(0, 80)], 2, 2, [80, 80]);
    expect(new TextDecoder().decode(bytes.slice(0, 6))).toBe('GIF89a');
    expect(bytes.at(-1)).toBe(0x3b);
  });

  it('rejects missing and incorrectly sized frames', () => {
    expect(() => encodeGif([], 1, 1, [])).toThrow('non-empty');
    expect(() => encodeApng([new ArrayBuffer(3)], 1, 1, [80])).toThrow('dimensions');
  });
});
