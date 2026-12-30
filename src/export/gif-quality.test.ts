import { describe, expect, it } from 'vitest';

import { encodeGif } from './animation-codec';

function globalPalette(bytes: Uint8Array): Array<[number, number, number]> {
  const packed = bytes[10]!;
  if ((packed & 0x80) === 0) return [];
  const size = 3 * (1 << ((packed & 0x07) + 1));
  const entries: Array<[number, number, number]> = [];
  for (let offset = 13; offset < 13 + size; offset += 3) {
    entries.push([bytes[offset]!, bytes[offset + 1]!, bytes[offset + 2]!]);
  }
  return entries;
}

function graphicControl(bytes: Uint8Array): { transparent: boolean; transparentIndex: number; delay: number } {
  for (let index = 0; index + 7 < bytes.length; index += 1) {
    if (bytes[index] === 0x21 && bytes[index + 1] === 0xf9 && bytes[index + 2] === 0x04) {
      return {
        transparent: (bytes[index + 3]! & 0x01) === 0x01,
        delay: bytes[index + 4]! | (bytes[index + 5]! << 8),
        transparentIndex: bytes[index + 6]!,
      };
    }
  }
  throw new Error('GIF has no graphic control extension');
}

describe('GIF colour fidelity', () => {
  it('keeps 5-bit red steps in an opaque frame instead of collapsing 4-bit pairs', () => {
    // 16 opaque colours with red values 16, 24, ..., 136. The old rgba4444 quantiser put each
    // neighbouring pair into the same 4-bit bin (8 colours); rgb565 keeps all 16 distinct.
    const width = 16;
    const pixels = new Uint8Array(width * 4);
    for (let x = 0; x < width; x += 1) {
      pixels[x * 4] = 16 + x * 8;
      pixels[x * 4 + 1] = 128;
      pixels[x * 4 + 2] = 128;
      pixels[x * 4 + 3] = 255;
    }
    const bytes = encodeGif([pixels.buffer], width, 1, [80]);
    expect(new TextDecoder().decode(bytes.subarray(0, 6))).toBe('GIF89a');
    expect(bytes.at(-1)).toBe(0x3b);

    const palette = globalPalette(bytes);
    const reds = new Set(palette.map(([red]) => red).filter((red) => red > 0));
    expect(reds.size).toBeGreaterThanOrEqual(12);
  });

  it('does not mark a fully opaque frame as transparent', () => {
    const pixels = new Uint8Array([
      200, 30, 40, 255,
      20, 180, 90, 255,
      10, 30, 220, 255,
      240, 220, 20, 255,
    ]);
    const bytes = encodeGif([pixels.buffer], 2, 2, [80]);
    const control = graphicControl(bytes);
    expect(control.transparent).toBe(false);
    expect(control.delay).toBe(8);
  });

  it('still gives a partly transparent frame a reserved transparent slot', () => {
    const pixels = new Uint8Array([
      200, 30, 40, 255,
      20, 180, 90, 128,
      10, 30, 220, 0,
      240, 220, 20, 255,
    ]);
    const bytes = encodeGif([pixels.buffer], 2, 2, [80]);
    const control = graphicControl(bytes);
    expect(control.transparent).toBe(true);
    expect(control.transparentIndex).toBe(0);
    expect(globalPalette(bytes).length).toBeLessThanOrEqual(256);
  });
});
