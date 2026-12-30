export function alphaChannel(pixels: Uint8ClampedArray): Uint8Array {
  const alpha = new Uint8Array(pixels.length / 4);
  for (let index = 0; index < alpha.length; index += 1) alpha[index] = pixels[index * 4 + 3]!;
  return alpha;
}

export function blurAlpha(alpha: Uint8Array, width: number, height: number, sigma: number): Uint8Array {
  if (sigma <= 0.01) return alpha.slice();
  const radius = Math.max(1, Math.ceil(sigma * 3));
  const kernel = gaussianKernel(radius, sigma);
  const horizontal = new Float32Array(alpha.length);
  const output = new Uint8Array(alpha.length);

  // The filter has finite support, so empty rows and columns cannot contribute. Find the
  // non-zero bounds once; everything outside them stays zero in both passes, which saves most of
  // the work on the padded faces effects run on and is bit-identical to filtering the full
  // surface because adding a zero term cannot change a non-negative sum.
  let minX = width;
  let maxX = -1;
  let minY = height;
  let maxY = -1;
  for (let y = 0; y < height; y += 1) {
    const row = y * width;
    for (let x = 0; x < width; x += 1) {
      if (alpha[row + x] === 0) continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  if (maxX < minX) return output;

  const startX = Math.max(0, minX - radius);
  const endX = Math.min(width - 1, maxX + radius);
  for (let y = minY; y <= maxY; y += 1) {
    const row = y * width;
    for (let x = startX; x <= endX; x += 1) {
      const low = Math.max(-radius, minX - x);
      const high = Math.min(radius, maxX - x);
      let value = 0;
      for (let offset = low; offset <= high; offset += 1) {
        value += alpha[row + x + offset]! * kernel[offset + radius]!;
      }
      horizontal[row + x] = value;
    }
  }

  // Walk the kernel offsets outside the columns so each pass reads a contiguous row. Accumulating
  // in ascending offset order keeps the same floating-point sum as the per-pixel loop.
  const span = endX - startX + 1;
  const accumulator = new Float64Array(span);
  const startY = Math.max(0, minY - radius);
  const endY = Math.min(height - 1, maxY + radius);
  for (let y = startY; y <= endY; y += 1) {
    accumulator.fill(0);
    const low = Math.max(-radius, minY - y);
    const high = Math.min(radius, maxY - y);
    for (let offset = low; offset <= high; offset += 1) {
      const weight = kernel[offset + radius]!;
      const row = (y + offset) * width + startX;
      for (let column = 0; column < span; column += 1) {
        accumulator[column]! += horizontal[row + column]! * weight;
      }
    }
    const outputRow = y * width + startX;
    for (let column = 0; column < span; column += 1) {
      output[outputRow + column] = Math.round(accumulator[column]!);
    }
  }
  return output;
}

/** Furthest a pixel can sit from the binarised boundary and still be one of its own edge pixels. */
const BOUNDARY_REACH = 1.5;

export function signedDistanceField(alpha: Uint8Array, width: number, height: number): Float32Array {
  const inside = new Uint8Array(alpha.length);
  const outside = new Uint8Array(alpha.length);
  for (let index = 0; index < alpha.length; index += 1) {
    const isInside = alpha[index]! >= 128;
    inside[index] = isInside ? 1 : 0;
    outside[index] = isInside ? 0 : 1;
  }
  const distanceToInside = euclideanDistanceTransform(inside, width, height);
  const distanceToOutside = euclideanDistanceTransform(outside, width, height);
  const result = new Float32Array(alpha.length);
  for (let index = 0; index < result.length; index += 1) {
    result[index] = inside[index] ? -distanceToOutside[index]! : distanceToInside[index]!;
  }

  // The transform above works on a mask binarised at 128, so it can only ever report whole-pixel
  // distances and every effect derived from it inherits that quantisation. Inside the anti-aliased
  // band the coverage already tells us where the true edge falls, so use it: a pixel that is 25%
  // covered has its edge a quarter of a pixel inside it. Fully covered and fully empty pixels keep
  // their transform distance.
  //
  // Coverage only locates an edge for a pixel the edge actually runs through. Partial coverage has
  // other causes -- a fill at reduced opacity, a blend that leaves the interior translucent, the
  // seam where two warp triangles meet -- and reading an edge out of those stamps a false boundary
  // through the middle of the shape that every effect downstream then traces. So refine only where
  // the transform already puts the pixel against the binarised boundary. That distance is exactly
  // 1 for an orthogonal neighbour of the opposite class and sqrt(2) for a diagonal one; anything
  // beyond is interior, and keeps the distance the transform measured.
  for (let index = 0; index < result.length; index += 1) {
    const coverage = alpha[index]!;
    if (coverage === 0 || coverage === 255) continue;
    if (Math.abs(result[index]!) > BOUNDARY_REACH) continue;
    result[index] = 0.5 - coverage / 255;
  }
  return result;
}

export function offsetAlpha(alpha: Uint8Array, width: number, height: number, dx: number, dy: number): Uint8Array {
  const output = new Uint8Array(alpha.length);
  const offsetX = Math.round(dx);
  const offsetY = Math.round(dy);
  for (let y = 0; y < height; y += 1) {
    const sourceY = y - offsetY;
    if (sourceY < 0 || sourceY >= height) continue;
    for (let x = 0; x < width; x += 1) {
      const sourceX = x - offsetX;
      if (sourceX >= 0 && sourceX < width) output[y * width + x] = alpha[sourceY * width + sourceX]!;
    }
  }
  return output;
}

function euclideanDistanceTransform(features: Uint8Array, width: number, height: number): Float32Array {
  const maximum = width * width + height * height + 1;
  const temporary = new Float64Array(features.length);
  const output = new Float32Array(features.length);
  const source = new Float64Array(Math.max(width, height));
  const transformed = new Float64Array(Math.max(width, height));
  const locations = new Int32Array(Math.max(width, height));
  const boundaries = new Float64Array(Math.max(width, height) + 1);

  for (let x = 0; x < width; x += 1) {
    for (let y = 0; y < height; y += 1) source[y] = features[y * width + x] ? 0 : maximum;
    edt1d(source, transformed, height, locations, boundaries);
    for (let y = 0; y < height; y += 1) temporary[y * width + x] = transformed[y]!;
  }
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) source[x] = temporary[y * width + x]!;
    edt1d(source, transformed, width, locations, boundaries);
    for (let x = 0; x < width; x += 1) output[y * width + x] = Math.sqrt(transformed[x]!);
  }
  return output;
}

function edt1d(
  source: Float64Array,
  output: Float64Array,
  length: number,
  locations: Int32Array,
  boundaries: Float64Array,
): void {
  let last = 0;
  locations[0] = 0;
  boundaries[0] = Number.NEGATIVE_INFINITY;
  boundaries[1] = Number.POSITIVE_INFINITY;

  for (let position = 1; position < length; position += 1) {
    let boundary = intersection(source, position, locations[last]!);
    while (boundary <= boundaries[last]!) {
      last -= 1;
      boundary = intersection(source, position, locations[last]!);
    }
    last += 1;
    locations[last] = position;
    boundaries[last] = boundary;
    boundaries[last + 1] = Number.POSITIVE_INFINITY;
  }

  last = 0;
  for (let position = 0; position < length; position += 1) {
    while (boundaries[last + 1]! < position) last += 1;
    const delta = position - locations[last]!;
    output[position] = delta * delta + source[locations[last]!]!;
  }
}

function intersection(source: Float64Array, first: number, second: number): number {
  return ((source[first]! + first * first) - (source[second]! + second * second)) / (2 * first - 2 * second);
}

function gaussianKernel(radius: number, sigma: number): Float32Array {
  const kernel = new Float32Array(radius * 2 + 1);
  let sum = 0;
  for (let offset = -radius; offset <= radius; offset += 1) {
    const value = Math.exp(-(offset * offset) / (2 * sigma * sigma));
    kernel[offset + radius] = value;
    sum += value;
  }
  for (let index = 0; index < kernel.length; index += 1) kernel[index] = kernel[index]! / sum;
  return kernel;
}
