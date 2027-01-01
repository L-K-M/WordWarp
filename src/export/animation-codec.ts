import { zlibSync } from 'fflate';
import { GIFEncoder, applyPalette, quantize } from 'gifenc';
import * as UPNG from 'upng-js';

const BAYER_4 = [
  0, 8, 2, 10,
  12, 4, 14, 6,
  3, 11, 1, 9,
  15, 7, 13, 5,
];

export function encodeApng(
  frames: ArrayBuffer[],
  width: number,
  height: number,
  delays: number[],
): Uint8Array {
  validateFrames(frames, width, height, delays);
  const encoded = new Uint8Array(UPNG.encode(frames, width, height, 0, delays));
  // UPNG 2.1 allocates raw bytes + 100. For small or incompressible images
  // the chunk headers alone can exceed the allowance, silently cutting off
  // the animation. Keep its palette and delta optimization for complete files.
  const end = [0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130];
  if (end.every((byte, i) => encoded[encoded.length - end.length + i] === byte)) return encoded;
  return encodeFullFrames(frames, width, height, delays);
}

// Write full RGBA frames with source blending so transparent pixels erase
// the previous frame. Size the output from the compressed data and headers.
function encodeFullFrames(frames: ArrayBuffer[], width: number, height: number, delays: number[]): Uint8Array {
  const pieces: Uint8Array[] = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])];
  function chunk(type: string, length: number, write?: (body: DataView) => void) {
    const bytes = new Uint8Array(length + 12);
    const view = new DataView(bytes.buffer);
    view.setUint32(0, length);
    bytes.set(new TextEncoder().encode(type), 4);
    write?.(new DataView(bytes.buffer, 8, length));
    view.setUint32(8 + length, UPNG.crc.crc(bytes, 4, length + 4));
    pieces.push(bytes);
  }
  chunk('IHDR', 13, (body) => {
    body.setUint32(0, width);
    body.setUint32(4, height);
    body.setUint8(8, 8);
    body.setUint8(9, 6); // RGBA
  });
  chunk('sRGB', 1, (body) => body.setUint8(0, 1));
  chunk('acTL', 8, (body) => body.setUint32(0, frames.length));
  let sequence = 0;
  const stride = width * 4;
  const rows = new Uint8Array((stride + 1) * height);
  frames.forEach((frame, index) => {
    chunk('fcTL', 26, (body) => {
      body.setUint32(0, sequence++);
      body.setUint32(4, width);
      body.setUint32(8, height);
      body.setUint16(20, delays[index]!);
      body.setUint16(22, 1000);
    });
    const rgba = new Uint8Array(frame);
    for (let y = 0; y < height; y++) {
      // Each row starts with a zero byte for the None filter.
      rows.set(rgba.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1);
    }
    const data = zlibSync(rows);
    const prefix = index === 0 ? 0 : 4;
    chunk(index === 0 ? 'IDAT' : 'fdAT', prefix + data.length, (body) => {
      if (index > 0) body.setUint32(0, sequence++);
      new Uint8Array(body.buffer, body.byteOffset + prefix, data.length).set(data);
    });
  });
  chunk('IEND', 0);
  const result = new Uint8Array(pieces.reduce((size, piece) => size + piece.length, 0));
  let offset = 0;
  for (const piece of pieces) {
    result.set(piece, offset);
    offset += piece.length;
  }
  return result;
}

export function encodeGif(
  frames: ArrayBuffer[],
  width: number,
  height: number,
  delays: number[],
): Uint8Array {
  validateFrames(frames, width, height, delays);
  const encoder = GIFEncoder();
  const pixelCount = width * height;
  frames.forEach((buffer, frameIndex) => {
    const source = new Uint8Array(buffer);
    let hasTransparency = false;
    for (let offset = 3; offset < source.length; offset += 4) {
      if (source[offset] !== 255) {
        hasTransparency = true;
        break;
      }
    }

    if (!hasTransparency) {
      // Every pixel stays opaque, so the fifth/sixth colour bits are free to use. This avoids
      // the 4-bit-per-channel alpha palette and the copy/dither pass entirely.
      const palette = quantize(source, 256, { format: 'rgb565' });
      const indexed = applyPalette(source, palette, 'rgb565');
      encoder.writeFrame(indexed, width, height, {
        palette,
        delay: delays[frameIndex] ?? 80,
        repeat: 0,
        transparent: false,
        dispose: 2,
      });
      return;
    }

    const rgba = new Uint8Array(buffer.slice(0));
    // Only opaque pixels may contribute to the palette, or transparent black would steal a slot
    // and could pull near-black artwork into the transparent index. `quantize` reads the whole
    // underlying buffer of its input, so the packed copy must start at byte zero and be exact.
    const opaque = new Uint8Array(source.length);
    let opaqueCount = 0;
    for (let y = 0; y < height; y += 1) {
      const bayerRow = (y & 3) * 4;
      for (let x = 0; x < width; x += 1) {
        const offset = (y * width + x) * 4;
        const threshold = ((BAYER_4[bayerRow + (x & 3)]! + 0.5) / 16) * 255;
        if (rgba[offset + 3]! <= threshold) {
          rgba[offset] = 0;
          rgba[offset + 1] = 0;
          rgba[offset + 2] = 0;
          rgba[offset + 3] = 0;
          continue;
        }
        rgba[offset + 3] = 255;
        opaque[opaqueCount] = rgba[offset]!;
        opaque[opaqueCount + 1] = rgba[offset + 1]!;
        opaque[opaqueCount + 2] = rgba[offset + 2]!;
        opaque[opaqueCount + 3] = 255;
        opaqueCount += 4;
      }
    }

    let palette: number[][];
    const indexed = new Uint8Array(pixelCount);
    if (opaqueCount === 0) {
      palette = [[0, 0, 0, 0]];
    } else {
      const opaquePixels = opaque.slice(0, opaqueCount);
      const opaquePalette = quantize(opaquePixels, 255, { format: 'rgb565' });
      const opaqueIndexed = applyPalette(opaquePixels, opaquePalette, 'rgb565');
      // Index 0 is reserved for transparency, so opaque colours shift up by one. Transparent
      // pixels stay at zero and are not searched against the palette at all.
      let cursor = 0;
      for (let pixel = 0; pixel < pixelCount; pixel += 1) {
        if (rgba[pixel * 4 + 3] === 0) continue;
        indexed[pixel] = opaqueIndexed[cursor++]! + 1;
      }
      palette = [[0, 0, 0, 0], ...opaquePalette];
    }
    encoder.writeFrame(indexed, width, height, {
      palette,
      delay: delays[frameIndex] ?? 80,
      repeat: 0,
      transparent: true,
      transparentIndex: 0,
      dispose: 2,
    });
  });
  encoder.finish();
  return encoder.bytes();
}

function validateFrames(frames: ArrayBuffer[], width: number, height: number, delays: number[]): void {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) {
    throw new Error('Animation dimensions must be positive integers');
  }
  if (frames.length === 0 || delays.length !== frames.length) {
    throw new Error('Animation frames and delays must be non-empty and have equal lengths');
  }
  const expectedBytes = width * height * 4;
  for (const frame of frames) {
    if (frame.byteLength !== expectedBytes) throw new Error('Animation frame dimensions do not match its RGBA buffer');
  }
  if (delays.some((delay) => !Number.isFinite(delay) || delay <= 0)) {
    throw new Error('Animation frame delays must be positive finite numbers');
  }
}
