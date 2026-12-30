import { createEffect } from '../effects/defaults';
import { createId } from '../lib/id';
import type {
  AnimationTrack,
  BevelEffect,
  BlendMode,
  DropShadowEffect,
  Effect,
  ExtrudeEffect,
  FillEffect,
  Gradient,
  InnerGlowEffect,
  InnerShadowEffect,
  LongShadowEffect,
  OuterGlowEffect,
  Paint,
  Point,
  PostEffect,
  ReflectionEffect,
  Rgba,
  SatinEffect,
  ShapeElement,
  StrokeEffect,
  TextElement,
  TextureOverlayEffect,
  WarpSpec,
} from '../model/types';
import type { Preset } from './types';

const none = (): WarpSpec => ({
  kind: 'none', adj: [0.5, 0.5], bend: 0, distortH: 0, distortV: 0, keepUpright: false,
});

const warp = (preset: NonNullable<WarpSpec['preset']>, bend = 0.78, adjustment = 0.55): WarpSpec => ({
  kind: 'preset', preset, adj: [adjustment, 0.5], bend, distortH: 0, distortV: 0, keepUpright: false,
});

const solid = (hex: string, alpha = 1): Paint => ({ kind: 'solid', color: hexColor(hex, alpha) });
const ramp = (rampId: string): Paint => ({ kind: 'ramp', rampId, angle: 90, variant: 1 });
const matcap = (matcapId: string): Paint => ({ kind: 'matcap', matcapId, rotation: 0, intensity: 1 });
const gradient = (
  colors: string[],
  angle = 90,
  type: 'linear' | 'radial' | 'angular' | 'reflected' | 'diamond' = 'linear',
): Paint => ({
  kind: 'gradient',
  gradient: {
    type,
    stops: colors.map((color, index) => ({ offset: index / (colors.length - 1), color: hexColor(color) })),
    angle,
    center: [0.5, 0.5],
    scale: 1,
    dither: true,
    interpolation: 'oklab',
  },
});

/**
 * A gradient with hand-placed stops.
 *
 * `gradient` above spaces its colours evenly, which is right for a wash and wrong for a lit
 * surface: metal is bands. The horizon in an airbrushed chrome logo is two stops almost touching,
 * the glare above it is wide and the shade below it narrow, and sliding stops apart like that is
 * what turns a wash into a reflection. Offsets are explicit and must be in ascending order, since
 * the schema refuses a document whose stops are shuffled.
 */
const bandedGradient = (
  stops: Array<[number, string]>,
  angle = 180,
  type: Gradient['type'] = 'linear',
  center: Point = [0.5, 0.5],
): Paint => ({
  kind: 'gradient',
  gradient: {
    type,
    stops: stops.map(([offset, color]) => ({ offset, color: hexColor(color) })),
    angle,
    center,
    scale: 1,
    dither: true,
    interpolation: 'oklab',
  },
});

/**
 * A hard-edged repeating stripe fill.
 *
 * Gradient stops alone cannot produce crisp bands: the Canvas2D paint resamples the gradient onto
 * an evenly spaced colour-stop grid, so any transition between two neighbouring stops is smoothed
 * across a cell of that grid. The trick is to place several identical stops per band (each landing
 * on the resampling grid) so a colour holds flat for most of its band and only ramps across the
 * single cell at the boundary. With `samplesPerBand` of 4, a band is three-quarters solid and the
 * transition is a quarter of a band wide, which reads as a clean stripe rather than a wash.
 */
function stripes(
  colors: [string, string],
  angle: number,
  bands: number,
  samplesPerBand = 4,
  type: 'linear' | 'angular' = 'linear',
): Paint {
  const cells = bands * samplesPerBand;
  const first = colors[0];
  const second = colors[1];
  const stops = Array.from({ length: cells + 1 }, (_, cell) => {
    const band = Math.floor(cell / samplesPerBand) % 2;
    return { offset: cell / cells, color: hexColor(band === 0 ? first : second) };
  });
  return {
    kind: 'gradient',
    gradient: { type, stops, angle, center: [0.5, 0.5], scale: 1, dither: true, interpolation: 'srgb' },
  };
}

function fill(paint: Paint): FillEffect {
  const effect = createEffect('fill');
  effect.paint = paint;
  return effect;
}

function stroke(width: number, color: string, position: StrokeEffect['position'] = 'outside'): StrokeEffect {
  const effect = createEffect('stroke');
  effect.width = width;
  effect.paint = solid(color);
  effect.position = position;
  return effect;
}

function bevel(
  size: number,
  style: BevelEffect['style'] = 'inner',
  depth = 130,
  technique: BevelEffect['technique'] = 'smooth',
): BevelEffect {
  const effect = createEffect('bevel');
  effect.size = size;
  effect.style = style;
  effect.depth = depth;
  effect.technique = technique;
  return effect;
}

function chiselBevel(size: number, depth = 130, style: BevelEffect['style'] = 'inner'): BevelEffect {
  return bevel(size, style, depth, 'chiselHard');
}

function shadow(color: string, distance = 14, size = 12, opacity = 0.68): DropShadowEffect {
  const effect = createEffect('dropShadow');
  effect.color = hexColor(color);
  effect.distance = distance;
  effect.size = size;
  effect.opacity = opacity;
  return effect;
}

function vhsShadow(color: string, angle: number): DropShadowEffect {
  const effect = shadow(color, 5, 0, 0.9);
  effect.angle = angle;
  effect.useGlobalLight = false;
  return effect;
}

/**
 * One spot-ink plate, laid down out of register.
 *
 * A riso runs each colour through a separate drum, so no two plates ever land in exactly the same
 * place -- and that drift is the whole aesthetic rather than a defect. A hard-edged, unblurred,
 * un-knocked-out drop shadow is exactly a second plate: same stencil, a few pixels off, and set to
 * multiply so the overlap darkens into a third colour the way wet ink over dry ink does.
 */
function inkPlate(color: string, distance: number, angle: number, opacity = 1): DropShadowEffect {
  const effect = createEffect('dropShadow');
  effect.color = hexColor(color);
  effect.distance = distance;
  effect.size = 0;
  effect.spread = 0;
  effect.angle = angle;
  effect.useGlobalLight = false;
  effect.knockout = false;
  effect.blendMode = 'multiply';
  effect.opacity = opacity;
  return effect;
}

/** Uneven ink lay-down. `scale` sets blotch size and is what the inspector's texture slider edits. */
function mottle(scale: number, blendMode: BlendMode, opacity: number): TextureOverlayEffect {
  const effect = texture('mottle', opacity);
  effect.scale = scale;
  effect.blendMode = blendMode;
  return effect;
}

function innerShadow(color: string, distance = 5, size = 9, opacity = 0.55): InnerShadowEffect {
  const effect = createEffect('innerShadow');
  effect.color = hexColor(color);
  effect.distance = distance;
  effect.size = size;
  effect.opacity = opacity;
  return effect;
}

function glow(color: string, size = 24, opacity = 0.8): OuterGlowEffect {
  const effect = createEffect('outerGlow');
  effect.paint = solid(color);
  effect.size = size;
  effect.opacity = opacity;
  return effect;
}

function innerGlow(color: string, size = 12, opacity = 0.6): InnerGlowEffect {
  const effect = createEffect('innerGlow');
  effect.paint = solid(color);
  effect.size = size;
  effect.opacity = opacity;
  return effect;
}

function extrude(depth: number, color: string, angle = 45): ExtrudeEffect {
  const effect = createEffect('extrude');
  effect.depth = depth;
  effect.angle = angle;
  effect.sidePaint = solid(color);
  return effect;
}

function longShadow(length: number, color: string, angle = 45, fade = false): LongShadowEffect {
  const effect = createEffect('longShadow');
  effect.length = length;
  effect.angle = angle;
  effect.paint = solid(color);
  effect.fade = fade;
  return effect;
}

function texture(
  pattern: Extract<TextureOverlayEffect['source'], { type: 'procedural' }>['pattern'],
  opacity = 0.2,
  scale = 1,
  rotation = 0,
): TextureOverlayEffect {
  const effect = createEffect('textureOverlay');
  effect.source = { type: 'procedural', pattern };
  effect.opacity = opacity;
  effect.scale = scale;
  effect.rotation = rotation;
  return effect;
}

/**
 * Contour-line overlay driven by the glyph's own distance field.
 *
 * The pattern paints white lines and leaves the gaps empty, so the blend mode decides what a ring
 * does to whatever is under it: `screen` and `linear-dodge` light them up, while `difference`
 * inverts the ground, which is how the same pattern draws dark rings on a pale fill. `scale` sets
 * ring spacing and is what the inspector's texture slider already edits. Unclipping lets the rings
 * carry on outside the letterform, which is the difference between a hatched glyph and a contour
 * map of a word.
 *
 * `rotation` is left alone deliberately and has no effect here: contours follow the glyph's own
 * distance field, so there is no grid for an angle to turn.
 */
function topography(
  scale: number,
  blendMode: BlendMode,
  opacity: number,
  clipToShape = true,
): TextureOverlayEffect {
  const effect = texture('topography', opacity);
  effect.scale = scale;
  effect.blendMode = blendMode;
  effect.clipToShape = clipToShape;
  return effect;
}

/**
 * Fine ruled squares laid across the face.
 *
 * `weave` is the closest thing the procedural set has to graph-paper ruling: a checkerboard on a
 * fixed three-pixel cell. Cell size is deliberately not a parameter here, because the pattern is
 * grid-locked to device pixels and ignores the effect's `scale` -- accepting one would advertise a
 * knob that does nothing.
 *
 * The blend mode is the load-bearing part. The texture default is `overlay`, which is symmetric
 * about mid-grey and so leaves a near-white ground essentially untouched -- and a near-white ground
 * is exactly what a ruled card is. Multiplying is what puts the ruling on the page.
 */
function grid(opacity: number): TextureOverlayEffect {
  const effect = texture('weave', opacity);
  effect.blendMode = 'multiply';
  return effect;
}

function reflection(height = 0.45, opacity = 0.32): ReflectionEffect {
  const effect = createEffect('reflection');
  effect.height = height;
  effect.opacity = opacity;
  return effect;
}

function satin(color: string, opacity = 0.45): SatinEffect {
  const effect = createEffect('satin');
  effect.color = hexColor(color);
  effect.opacity = opacity;
  return effect;
}

function post(type: PostEffect['type'], params: PostEffect['params'], opacity = 0.65): PostEffect {
  const effect = createEffect('post');
  effect.type = type;
  effect.params = params;
  effect.opacity = opacity;
  return effect;
}

/**
 * Ordered-dither post pass.
 *
 * `levels` is the palette depth per channel, `matrix` the Bayer tile size, `dot` the pitch of one
 * matrix cell in logical pixels, and `hardEdge` decides whether coverage is thresholded with the
 * same matrix -- which is what removes the anti-aliased fringe a genuine one-bit image never had.
 * `dot` has no default here on purpose: the renderer already defines one, and a second default
 * that disagreed with it would silently give a preset author a different pattern than the same
 * parameters produce anywhere else. Opacity stays at 1: blending a dithered layer back over the
 * smooth one it came from would just reintroduce the tones it exists to remove.
 */
function dither(levels: number, matrix: number, dot: number, hardEdge = true): PostEffect {
  return post('dither', { levels, matrix, dot, hardEdge }, 1);
}

/**
 * Prism dispersion: the channels fan out along the radius, widening toward the rim.
 *
 * The default aberration is a fixed horizontal RGB split, which is a signal fault -- the right
 * model for the VHS presets that use it, and the wrong one for glass. Real optics separate
 * wavelengths *radially*, which is why a lens is sharp on axis and fringed at the edge.
 */
function dispersion(amount: number, opacity: number): PostEffect {
  return post('aberration', { amount, mode: 'radial' }, opacity);
}

function pillowBevel(size: number, depth: number, highlight: string): BevelEffect {
  const effect = bevel(size, 'pillow', depth);
  effect.highlight = { color: hexColor(highlight), blendMode: 'screen', opacity: 0.95 };
  effect.useGlobalLight = false;
  effect.angle = 118;
  effect.altitude = 52;
  return effect;
}

/**
 * Resolution reduction. `size` is the block edge in logical pixels; `crisp` rounds each block's
 * coverage in or out, which is what gives a sprite its hard, unantialiased silhouette.
 */
function pixelate(size: number, crisp = true): PostEffect {
  // Opacity stays at 1: blending a blocky layer back over the smooth one it came from would
  // reintroduce exactly the detail the effect exists to throw away.
  return post('pixelate', { size, crisp }, 1);
}

/**
 * One band of a false-colour ramp keyed to depth inside the glyph.
 *
 * An inner glow's mask is a linear falloff from the outline to `size` pixels in, so a stack of
 * them, largest first, paints a colour ramp along the glyph's own distance field: the last one
 * drawn owns the pixels nearest the edge, and each earlier one shows through further in, with the
 * fill left over at the core. That gives a heat map without a heat-map effect -- the ramp follows
 * the letterform rather than a gradient axis, so a thin stem reads cool all the way through and a
 * thick one lights up in the middle, which is what an instrument actually shows.
 *
 * ## Choosing the sizes
 *
 * Depth inside a letter is bounded by half its stem width -- five to ten pixels for normal-weight
 * text at a typical size -- and that is the whole range the ramp has to fit into.
 *
 * What matters is the *narrowest* band. It has to sit comfortably inside half a stem, because it
 * is the one drawn last and it is what makes the rim a rim rather than the whole letter. The
 * widest band is deliberately larger than half a stem: its falloff is correspondingly shallow, so
 * it is still contributing at the stem's centre, which is what keeps the ramp continuous instead
 * of stopping partway in.
 *
 * The failure mode is not a band failing to reach the middle. It is every band being wide relative
 * to the stem, at which point they all overlap at similar strengths everywhere and the ramp
 * collapses into one muddy blend with no zones in it.
 */
function heatBand(color: string, size: number, opacity = 1): InnerGlowEffect {
  const effect = innerGlow(color, size, opacity);
  // Both of these happen to be the inner-glow defaults, and both are stated anyway because the
  // ramp depends on them: `edge` is the direction the falloff runs, and `normal` is what makes a
  // band replace the one under it instead of mixing into it. Neither is a detail a reader should
  // have to go and look up to know whether the stack is doing what it claims.
  effect.source = 'edge';
  effect.blendMode = 'normal';
  return effect;
}

function sparkleTrack(): AnimationTrack {
  return { id: 'sparkle-track', kind: 'sparkle', enabled: true, duration: 2, params: { amount: 16 }, seed: 971 };
}

/**
 * A stable, small seed for a preset's procedural texture.
 *
 * Applying a preset gives every effect a fresh id, so the historic id-derived texture seed made
 * the same look produce different grain each time it was applied. Presets now carry a fixed
 * seed derived from their id and effect position; documents saved before this keep deriving
 * their seed from the effect id and look unchanged.
 */
function presetTextureSeed(presetId: string, effectIndex: number): number {
  const value = `${presetId}:${effectIndex}`;
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return 1 + ((hash >>> 0) % 1_000_000);
}

function definePreset(
  id: string,
  name: string,
  category: Preset['category'],
  preview: string[],
  effects: Effect[],
  presetWarp: WarpSpec = none(),
  tags: string[] = [],
  animations: AnimationTrack[] = [],
): Preset {
  effects.forEach((effect, index) => {
    effect.id = `${id}-${effect.kind}-${index}`;
    if (effect.kind === 'textureOverlay') effect.seed = presetTextureSeed(id, index);
  });
  return {
    id,
    name,
    category,
    preview,
    tags: [category, ...tags],
    animated: animations.length > 0,
    apply: { effects, warp: presetWarp, animations },
  };
}

export const BUILT_IN_PRESETS: Preset[] = [
  definePreset('chrome-classic', 'Chrome Classic', 'metallic', ['#dcecf7', '#13253c', '#fcffff', '#234762'], [
    shadow('#0a0c12', 12, 12, 0.62), fill(ramp('chrome')), bevel(8, 'inner', 140), stroke(2, '#1a1a1a'),
  ], none(), ['chrome', 'office', 'metal']),
  definePreset('liquid-chrome', 'Liquid Chrome', 'metallic', ['#f8ffff', '#b7d0e8', '#4a4a52', '#10131c'], [
    shadow('#172134', 10, 18, 0.5), fill(matcap('liquid-mercury')), bevel(16, 'pillow', 180), satin('#d7f0ff', 0.2), innerGlow('#ffffff', 8, 0.55),
  ], none(), ['mercury', 'gloss']),
  definePreset('gold-bar', 'Gold Bar', 'metallic', ['#fbe6a9', '#bb8c39', '#6f4823', '#fff3c9'], [
    shadow('#3b2808', 14, 12), fill(ramp('gold-ii')), bevel(12, 'inner', 160), innerShadow('#4a2d08', 4, 8), stroke(2, '#6b4f18'),
  ], none(), ['gold', 'luxury']),
  definePreset('brass-plaque', 'Brass Plaque', 'metallic', ['#503d2c', '#f3d481', '#786038', '#efe0a9'], [
    fill(ramp('brass')), bevel(14, 'emboss', 150), texture('noise', 0.12), innerShadow('#3d2507', 5, 7),
  ], none(), ['brass', 'engraved']),
  definePreset('cold-steel', 'Cold Steel', 'metallic', ['#f3f7ff', '#becadd', '#506582', '#d6e1ef'], [
    fill(ramp('silver')), texture('grain', 0.16), bevel(9, 'inner', 130), stroke(1.5, '#313844'),
  ], none(), ['silver', 'brushed']),
  definePreset('gunmetal', 'Gunmetal', 'metallic', ['#2b2d33', '#5a5f6b', '#c3c8d2', '#111318'], [
    shadow('#050609', 10, 8), fill(gradient(['#c3c8d2', '#3f434c', '#202229'])), bevel(9, 'inner', 150), stroke(2, '#0b0c0e'),
  ], none(), ['dark', 'steel']),
  definePreset('rose-gold', 'Rose Gold', 'metallic', ['#f7d4c4', '#e8a08d', '#b85c47', '#7d3423'], [
    shadow('#5d281d', 9, 14, 0.45), fill(gradient(['#f7d4c4', '#e8a08d', '#7d3423'])), bevel(11), innerGlow('#ffd7c5', 10, 0.45),
  ], none(), ['pink', 'copper']),
  definePreset('holographic-foil', 'Holographic Foil', 'metallic', ['#ff6ec7', '#6ec7ff', '#6effb8', '#fff36e'], [
    fill(gradient(['#ff6ec7', '#6ec7ff', '#6effb8', '#fff36e', '#ff6ec7'], 35, 'angular')), bevel(10), stroke(2, '#ffffff'),
  ], none(), ['iridescent', 'rainbow']),

  // ## Gradient metals
  //
  // The airbrushed half of the metal shelf. The ramp and matcap metals above simulate a material;
  // these reproduce a *print* of one -- the chrome logo on an arcade flyer, the steel nameplate on
  // a synth -- which was laid down as bands of colour meeting on a horizon. Every fill here is a
  // hand-banded gradient, so each is also a live demonstration of the inspector's gradient editor:
  // the stops these were built from are the ones its swatches edit. Between them the four drawable
  // gradient geometries all appear -- banded linear, reflected, angular, radial -- so the picker
  // shows what each one is for.
  definePreset('meltorama', 'Meltorama', 'metallic', ['#eef2fc', '#8890b4', '#2b3050', '#e0447e'], [
    // The magenta plate is registration drift rather than light: hard-edged, on its own angle,
    // under everything -- which is what keeps the steel face reading as steel and not as pink-lit.
    // Shadow angles point at the light, so 135 casts the plate down-right; extrude angles point
    // where the depth goes, so 90 drops it straight below.
    vhsShadow('#e0447e', 135),
    extrude(14, '#141a30', 90),
    // A polished bar's luminance is a V, not a slope: brightest at both ends, darkest at the
    // waist, because the surface reflects sky at the top, sky again below, and the dark room in
    // between. The waist drops fast -- 0.42 to 0.5 -- which is what reads as a reflection line
    // rather than a shade.
    fill(bandedGradient([
      [0, '#f6f8fe'], [0.16, '#c9d2ee'], [0.42, '#6d7398'], [0.5, '#353a5c'],
      [0.56, '#4d5478'], [0.78, '#aab1d0'], [1, '#eef2fc'],
    ])),
    bevel(6, 'inner', 130),
    stroke(2, '#10142a'),
  ], none(), ['metal', 'steel', 'banded', 'airbrush', 'poster']),
  definePreset('meltorama-ii', 'Meltorama II', 'metallic', ['#f4f6fd', '#c3c9e4', '#41466b', '#d6428e'], [
    // The same steel as Meltorama with the reflection line relaxed into one slow melt: the
    // luminance still runs very bright, bright, dark at the waist, bright, very bright -- the
    // profile every polished-metal logo shares -- but here each transition is a wash rather than
    // a band. The pink rides the top edge as a rim, and the depth is a plain dark drop.
    vhsShadow('#d6428e', 205),
    extrude(10, '#0c102b', 85),
    fill(bandedGradient([
      [0, '#f4f6fd'], [0.22, '#c3c9e4'], [0.5, '#41466b'], [0.72, '#9aa1c4'], [1, '#eef1fa'],
    ])),
    bevel(4, 'inner', 110),
  ], none(), ['metal', 'steel', 'satin', 'melt', 'poster']),
  definePreset('showroom-chrome', 'Showroom Chrome', 'metallic', ['#ffffff', '#cfd4d9', '#16181c', '#f2f4f7'], [
    // The badge chrome on a car boot: one monochrome gloss profile, white sky fading down the top
    // half, a hard reflection line just under centre, a near-black room below it, and the floor
    // bouncing back up to silver at the baseline. The two stops at 0.52/0.53 are the hard line;
    // everything else is wash.
    shadow('#63666e', 8, 18, 0.5),
    fill(bandedGradient([
      [0, '#ffffff'], [0.3, '#cfd4d9'], [0.52, '#9aa0a8'], [0.53, '#16181c'],
      [0.62, '#3a3f47'], [0.85, '#b9bfc7'], [1, '#f2f4f7'],
    ])),
    bevel(7, 'inner', 150),
    stroke(2, '#878d95'),
  ], none(), ['chrome', 'gloss', 'showroom', 'badge', 'silver']),
  definePreset('trophy-gold', 'Trophy Gold', 'metallic', ['#fdf6d8', '#d4a93f', '#7a5210', '#f0d070'], [
    // The studio-logo gold -- the shield, the channel initial, the game crest. Same luminance V
    // as the chromes, in metal-leaf yellows, with a hard chisel doing the cut-serif facets those
    // marks are stamped with and a deep umber keyline holding it against any ground.
    shadow('#1a1206', 10, 8, 0.6),
    fill(bandedGradient([
      [0, '#fdf6d8'], [0.16, '#f7e28a'], [0.42, '#d4a93f'], [0.5, '#7a5210'],
      [0.56, '#c08a26'], [0.78, '#f0d070'], [1, '#fdf0b8'],
    ])),
    chiselBevel(9, 180),
    innerShadow('#4a3006', 3, 6, 0.4),
    stroke(2.5, '#5c3d0c'),
  ], none(), ['trophy', 'gold', 'logo', 'badge', 'emblem']),
  definePreset('airbrush-chrome', 'Airbrush Chrome', 'metallic', ['#dff3ff', '#8fc7ee', '#5c3a1e', '#e8c390'], [
    // The canonical logo chrome: sky above, desert below, meeting on a horizon of two stops
    // nearly touching. Everything else on the letter exists to sell that reflection.
    shadow('#101319', 12, 10, 0.6),
    fill(bandedGradient([
      [0, '#dff3ff'], [0.16, '#8fc7ee'], [0.42, '#f2faff'], [0.49, '#ffffff'],
      [0.52, '#5c3a1e'], [0.62, '#a97848'], [0.78, '#e8c390'], [1, '#fdf3dc'],
    ])),
    bevel(9, 'inner', 150),
    stroke(2, '#1c1108'),
  ], none(), ['chrome', 'airbrush', 'horizon', '80s']),
  definePreset('molten-gold', 'Molten Gold', 'metallic', ['#fff8d8', '#f2c14e', '#8a5a17', '#f7d878'], [
    // Gold Bar above is the Office ramp; this is the airbrushed reading of the same material,
    // with the dark horizon band sitting just under centre the way a poured ingot catches it.
    shadow('#2e1c04', 12, 10, 0.6),
    fill(bandedGradient([
      [0, '#fff8d8'], [0.12, '#ffe9a3'], [0.38, '#f2c14e'], [0.5, '#8a5a17'],
      [0.56, '#c98f2d'], [0.75, '#f7d878'], [1, '#fff3c4'],
    ])),
    bevel(10, 'inner', 160),
    innerShadow('#4a2d08', 4, 8),
    stroke(2, '#5c3c10'),
  ], none(), ['gold', 'banded', 'luxury']),
  definePreset('sterling-mirror', 'Sterling Mirror', 'metallic', ['#ffffff', '#c7d0e2', '#8b93a8', '#3c4358'], [
    // The reflected geometry is the polished-bar effect in one move: a bright spine across the
    // middle of the word, falling away identically to both edges.
    shadow('#0b0e16', 10, 10, 0.55),
    fill(gradient(['#3c4358', '#8b93a8', '#e8edf6', '#ffffff'], 180, 'reflected')),
    bevel(8, 'inner', 140),
    stroke(1.5, '#232838'),
  ], none(), ['silver', 'polished', 'mirror', 'bar']),
  definePreset('turbine', 'Turbine', 'metallic', ['#f2f4f8', '#9aa0ae', '#7c8292', '#e8eaf0'], [
    // Spun metal: an angular sweep of alternating silver tones is what a machined face does to
    // light. Scrolling the gradient stops rotates the spun bands the way a specular sweep rotates
    // a ramp; `specularSweep` only drives matcap and ramp paints, so it left this gradient still.
    shadow('#0d0f14', 10, 8, 0.55),
    fill(gradient(['#e8eaf0', '#9aa0ae', '#f2f4f8', '#7c8292', '#e8eaf0', '#a6acba', '#f5f7fa', '#878d9c', '#e8eaf0'], 0, 'angular')),
    bevel(8, 'inner', 150),
    stroke(2, '#1a1d26'),
  ], none(), ['spun', 'machined', 'silver', 'animated'], [
    { id: 'turbine-sweep', kind: 'rainbowScroll', enabled: true, duration: 4, params: {}, seed: 8 },
  ]),
  definePreset('chrome-dome', 'Chrome Dome', 'metallic', ['#ffffff', '#dfe5ef', '#9099ac', '#2e3342'], [
    // A radial silver with the highlight pushed off-centre reads as a domed stud; the centre
    // parameter is the whole trick, and it is what the radial geometry is for.
    shadow('#0b0d13', 10, 10, 0.5),
    fill(bandedGradient([
      [0, '#ffffff'], [0.25, '#dfe5ef'], [0.55, '#9099ac'], [0.8, '#4c5266'], [1, '#2e3342'],
    ], 0, 'radial', [0.38, 0.3])),
    bevel(12, 'pillow', 170),
    innerGlow('#ffffff', 8, 0.4),
    stroke(1.5, '#1b1f2b'),
  ], none(), ['dome', 'stud', 'polished', 'silver']),

  definePreset('outrun-sunset', 'Outrun Sunset', 'synthwave', ['#ff00ff', '#ff1493', '#ff7f50', '#ffd700'], [
    shadow('#00e5ff', 12, 5, 0.8), glow('#ff00d4', 28, 0.75), fill(gradient(['#ffd700', '#ff7f50', '#ff1493', '#6b1ad6'])), bevel(7),
  ], warp('textSlantUp', 0.42), ['sunset', 'retro']),
  definePreset('chrome-sunset', 'Chrome Sunset', 'synthwave', ['#7fdbff', '#ffffff', '#ff2d95', '#5c1a8a'], [
    // The gradient metals' horizon chrome dressed for the grid: night sky over neon ground, the
    // reflection line at the same near-touching pair of stops, and the pink plate offset below.
    glow('#00e5ff', 24, 0.5),
    vhsShadow('#ff2d95', 270),
    fill(bandedGradient([
      [0, '#0e1836'], [0.08, '#7fdbff'], [0.3, '#eaffff'], [0.48, '#ffffff'],
      [0.52, '#ff2d95'], [0.68, '#b3186e'], [0.85, '#5c1a8a'], [1, '#2a0f4e'],
    ])),
    bevel(7, 'inner', 140),
    stroke(2, '#120826'),
  ], warp('textSlantUp', 0.35), ['chrome', 'outrun', 'horizon', 'banded']),
  definePreset('neon-grid', 'Neon Grid', 'synthwave', ['#00ffff', '#ff00ff', '#191970', '#0d0221'], [
    // The dark face is opaque so the cyan outline and both glows draw from a full-coverage
    // silhouette; a translucent face lowers the coverage their masks are measured from. The dark
    // interior still reads as an unlit tube, which is what a neon sign is between its lines.
    glow('#ff00ff', 38, 0.65), glow('#00ffff', 17, 0.95), fill(solid('#0a1730')), stroke(4, '#00ffff'),
  ], none(), ['neon', 'cyan']),
  definePreset('miami-vice', 'Miami Vice', 'synthwave', ['#40e0d0', '#ff7f50', '#fc8eac', '#98fb98'], [
    glow('#ff8ac6', 16, 0.45), longShadow(72, '#293078', 45), fill(gradient(['#40e0d0', '#ff7f50', '#fc8eac'], 45)), stroke(2, '#ffffff'),
  ], none(), ['pastel', '80s']),
  definePreset('chrome-magenta', 'Chrome & Magenta', 'synthwave', ['#eff9fa', '#172c45', '#ff0090', '#00e7ff'], [
    shadow('#00e7ff', 12, 5, 0.75), glow('#ff0090', 30, 0.75), fill(ramp('chrome-ii')), bevel(8),
  ], warp('textSlantUp', 0.32), ['chrome', 'pink']),
  definePreset('laser-beam', 'Laser Beam', 'synthwave', ['#39ff14', '#00ffff', '#ffffff', '#071018'], [
    // Opaque dark green face so the white line, inner green glow and cyan bloom have full geometry
    // to work from, and the letter stays readable on a light page as well as a dark one.
    glow('#00ffff', 34, 0.8), fill(solid('#0b2310')), innerGlow('#39ff14', 10, 0.55),
    stroke(3, '#eafff2'), post('scanlines', { amount: 0.16, period: 4 }, 0.5),
  ], none(), ['laser', 'green']),
  definePreset('vhs-tracking', 'VHS Tracking', 'synthwave', ['#ff0000', '#00ffff', '#ffffff', '#1a1a1a'], [
    fill(solid('#f4f6ff')), post('aberration', { amount: 4 }, 0.85), post('glitch', { amount: 0.25 }, 0.55), post('grain', { amount: 0.12 }, 0.4),
  ], none(), ['vhs', 'glitch']),

  definePreset('aqua-gel', 'Aqua Gel', 'y2k', ['#ffffff', '#7ec8ff', '#0a84ff', '#00417a'], [
    shadow('#00305c', 10, 14, 0.5), fill(gradient(['#ffffff', '#7ec8ff', '#0a84ff', '#00417a'])), innerGlow('#ffffff', 10, 0.55), innerShadow('#00345f', 4, 8), stroke(1.5, '#004b8d'),
  ], none(), ['aqua', 'gel']),
  definePreset('web20-gloss', 'Web 2.0 Gloss', 'y2k', ['#ffffff', '#d0e8ff', '#5aa9e6', '#1b6ca8'], [
    // The top of the gloss is pale by design, so a deeper blue keyline keeps the letter from
    // dissolving into a white or transparent ground.
    glow('#7ec8ff', 15, 0.4), fill(gradient(['#eef8ff', '#bfe3ff', '#5aa9e6', '#1b6ca8'])),
    innerGlow('#ffffff', 13, 0.6), stroke(3, '#1a5686'), reflection(),
  ], none(), ['gloss', 'web']),
  definePreset('millennium-chrome', 'Millennium Chrome', 'y2k', ['#f4fbff', '#c2d8ea', '#7d95ad', '#f0f8ff'], [
    // Frutiger-era brushed aluminium: the same banded construction as the metal shelf, washed
    // toward white and blue so it reads as a device bezel rather than an arcade flyer.
    shadow('#12202e', 10, 12, 0.45),
    fill(bandedGradient([
      [0, '#f4fbff'], [0.2, '#c2d8ea'], [0.45, '#eef7ff'], [0.55, '#7d95ad'],
      [0.8, '#b8cede'], [1, '#f0f8ff'],
    ])),
    bevel(10, 'inner', 150),
    innerGlow('#ffffff', 10, 0.5),
    stroke(1.5, '#4a6a85'),
    reflection(0.4, 0.25),
  ], none(), ['aluminium', 'aero', 'banded', 'gloss']),
  definePreset('gel-gloss', 'Gel Gloss', 'y2k', ['#e8fdff', '#4fc4da', '#0d8ba6', '#d6fbff'], [
    // The two-zone button gloss: a pale tint washing down the top half, a hard highlight line at
    // the equator, the saturated body below it, and the rim bouncing bright again at the bottom
    // edge. The 0.49/0.51 pair is the equator; the pillow bevel is the swell that makes the line
    // read as a reflection on a curved surface rather than a stripe.
    shadow('#063540', 8, 12, 0.45),
    fill(bandedGradient([
      [0, '#e8fdff'], [0.22, '#9fe7f2'], [0.49, '#4fc4da'], [0.51, '#0d8ba6'],
      [0.75, '#0fa9c4'], [1, '#d6fbff'],
    ])),
    bevel(14, 'pillow', 170),
    innerGlow('#ffffff', 8, 0.5),
  ], none(), ['gel', 'gloss', 'button', 'aqua', 'two-tone']),
  definePreset('bubble-inflate', 'Bubble Inflate', 'y2k', ['#ff9ec7', '#ff5fa2', '#d61f69', '#ffffff'], [
    shadow('#8f174c', 8, 12, 0.45), fill(gradient(['#ffffff', '#ff9ec7', '#d61f69'])), bevel(24, 'pillow', 190), innerGlow('#ffffff', 12, 0.65),
  ], warp('textInflate', 0.88, 0.7), ['bubble', 'pink']),
  definePreset('carbon-fibre', 'Carbon Fibre', 'y2k', ['#1c1c1e', '#3a3a3c', '#777b83', '#09090a'], [
    fill(gradient(['#666970', '#1c1c1e', '#09090a'])), texture('weave', 0.38), bevel(8, 'inner', 170), stroke(1.5, '#050506'),
  ], none(), ['carbon', 'dark']),
  definePreset('glitter-text', 'Glitter Text', 'y2k', ['#ff69b4', '#ffd700', '#ffffff', '#b437ff'], [
    glow('#ff69d4', 18, 0.55), fill(gradient(['#ff69b4', '#ffd700', '#ffffff', '#b437ff'], 25)), texture('grain', 0.45),
  ], none(), ['glitter', 'animated'], [sparkleTrack()]),

  definePreset('wordart-classic', 'WordArt Classic', 'nineties', ['#ef426b', '#f4df63', '#65ca78', '#496ecb'], [
    extrude(28, '#274087', 320), fill(ramp('rainbow')), stroke(2, '#17214f'),
  ], warp('textSlantUp', 0.55), ['office', 'rainbow']),
  definePreset('memphis-party', 'Memphis Party', 'nineties', ['#ffd93d', '#ff6b6b', '#4ecdc4', '#1a1a2e'], [
    shadow('#1a1a2e', 12, 0.5, 0.9), fill(solid('#ffd93d')), stroke(7, '#1a1a2e'),
  ], warp('textWave1', 0.28), ['memphis', 'party']),
  definePreset('nickelodeon-splat', 'Nickelodeon Splat', 'nineties', ['#f57d0d', '#ffffff', '#652600', '#ffb04b'], [
    shadow('#6e2500', 8, 4), fill(solid('#f57d0d')), stroke(5, '#ffffff'),
  ], warp('textArchUp', 0.72), ['orange', 'splat']),
  definePreset('extreme-sports', 'Extreme Sports', 'nineties', ['#000000', '#ff3b00', '#ffffff', '#4b4b4b'], [
    shadow('#000000', 13, 2, 0.9), fill(gradient(['#ffffff', '#ff3b00', '#760d00'])), bevel(8, 'inner', 180), texture('grain', 0.2),
  ], warp('textSlantUp', 0.72), ['sport', 'grunge']),
  definePreset('lisa-frank', 'Lisa Frank', 'nineties', ['#ff6ec7', '#a06eff', '#6ec7ff', '#fff36e'], [
    glow('#ff6ec7', 22, 0.7), fill(gradient(['#ff6ec7', '#a06eff', '#6ec7ff', '#6effb8', '#fff36e'], 40)), stroke(4, '#ffffff'), texture('grain', 0.22),
  ], warp('textWave2', 0.35), ['rainbow', 'sparkle']),
  definePreset('graffiti-wildstyle', 'Graffiti Wildstyle', 'nineties', ['#00d4ff', '#ff00a0', '#ffe600', '#000000'], [
    shadow('#000000', 11, 2, 0.9), fill(gradient(['#ffe600', '#ff00a0', '#00d4ff'], 35)), stroke(8, '#000000'), stroke(2, '#ffffff'),
  ], warp('textWave4', 0.38), ['graffiti', 'wildstyle']),

  definePreset('deep-extrude', 'Deep Extrude', 'dimensional', ['#ff4757', '#992637', '#3c111b', '#ffffff'], [
    shadow('#19070b', 18, 14, 0.55), extrude(72, '#8f2332', 42), fill(gradient(['#ff8a95', '#ff4757', '#a91f31'])), stroke(2, '#6d1724'),
  ], none(), ['3d', 'deep']),
  definePreset('isometric-block', 'Isometric Block', 'dimensional', ['#5352ed', '#3742a0', '#2f3542', '#a4a3ff'], [
    extrude(58, '#3742a0', 30), fill(solid('#5352ed')), stroke(2, '#242861'),
  ], none(), ['isometric', 'block']),
  definePreset('long-shadow-flat', 'Long Shadow Flat', 'dimensional', ['#ff6348', '#c83f31', '#ffe8df', '#25233b'], [
    longShadow(150, '#25233b', 45, true), fill(solid('#ff6348')),
  ], none(), ['flat', 'shadow']),
  definePreset('letterpress', 'Letterpress', 'dimensional', ['#efe7d8', '#3a3226', '#b6aa97', '#ffffff'], [
    // Warm beige card with a debossed edge and a hairline ink boundary, so the impressed word is
    // still legible against a pale or transparent ground without turning into an outlined style.
    fill(solid('#d0c3ad')), innerShadow('#3a3226', 3, 7, 0.7), innerGlow('#ffffff', 5, 0.55),
    stroke(2.5, '#6b5c45'),
  ], none(), ['paper', 'emboss']),
  definePreset('inflated-balloon', 'Inflated Balloon', 'dimensional', ['#ff4d6d', '#ffffff', '#a91039', '#ffb1c0'], [
    shadow('#8a0f31', 10, 16, 0.5), fill(gradient(['#ffffff', '#ff9aad', '#ff4d6d', '#a91039'])), bevel(30, 'pillow', 220), innerGlow('#ffffff', 14, 0.7),
  ], warp('textInflate', 0.94, 0.8), ['balloon', 'pillow']),
  definePreset('frosted-glass', 'Frosted Glass', 'dimensional', ['#eafdff', '#bfe9ff', '#9fd4ff', '#ffffff'], [
    shadow('#1b3a55', 12, 18, 0.4), glow('#bfe9ff', 26, 0.4),
    Object.assign(fill(gradient(['#d9f2ff', '#a4d9ff', '#76b9e8', '#c9efff'])), { opacity: 0.7 }),
    innerGlow('#ffffff', 14, 0.55),
    Object.assign(bevel(6, 'inner', 90), {
      highlight: { color: [1, 1, 1, 1], blendMode: 'screen', opacity: 0.5 },
      shadow: { color: [0.5, 0.65, 0.8, 1], blendMode: 'multiply', opacity: 0.35 },
    }),
    texture('grain', 0.08),
    Object.assign(stroke(4.5, '#235f82'), { opacity: 0.95 }),
    reflection(0.35, 0.2),
  ], none(), ['glass', 'glassmorphism', 'modern']),
  definePreset('clay', 'Clay', 'dimensional', ['#f6cdbd', '#e0a18b', '#b86a52', '#4a1f12'], [
    shadow('#4a1f12', 7, 16, 0.4),
    fill(gradient(['#f6cdbd', '#e0a18b', '#b86a52'])),
    Object.assign(bevel(28, 'pillow', 150), {
      technique: 'smooth',
      highlight: { color: [1, 0.97, 0.93, 1], blendMode: 'screen', opacity: 0.28 },
      shadow: { color: [0.32, 0.2, 0.16, 1], blendMode: 'multiply', opacity: 0.42 },
    }),
    innerShadow('#7a3522', 4, 10, 0.3),
    texture('grain', 0.05),
  ], warp('textInflate', 0.5, 0.55), ['clay', 'plasticine', 'matte']),
  definePreset('stained-glass', 'Stained Glass', 'dimensional', ['#c01a4a', '#1a6cc0', '#1ac089', '#0a0a0a'], [
    shadow('#000000', 9, 6, 0.55),
    fill(gradient(['#c01a4a', '#1a6cc0', '#1ac089', '#e0a312'], 45)),
    bevel(5, 'emboss', 110),
    innerGlow('#ffd97a', 7, 0.3),
    stroke(7, '#0a0a0a'),
  ], warp('textArchUp', 0.5), ['stained-glass', 'lead', 'tiffany']),
  definePreset('topographic-taffy', 'Topographic Taffy', 'dimensional', ['#fff4cf', '#d9ed92', '#65c6a6', '#2d8b8c', '#f2b84b', '#e85d4f'], [
    shadow('#0e1d2d', 10, 8, 0.52),
    extrude(18, '#173d4a', 48),
    fill(solid('#fff4cf')),
    texture('grain', 0.12),
    stroke(15, '#d9ed92', 'inside'),
    stroke(12, '#65c6a6', 'inside'),
    stroke(9, '#2d8b8c', 'inside'),
    stroke(6, '#f2b84b', 'inside'),
    stroke(3, '#e85d4f', 'inside'),
    stroke(2, '#182936'),
  ], warp('textCanUp', 0.36, 0.55), ['topographic', 'contour', 'map', 'strata', 'taffy', 'paper-cut', 'cartography']),

  definePreset('vaporwave-mall', 'Vaporwave Mall', 'synthwave', ['#ff71ce', '#01cdfe', '#fffb96', '#2d1b4e'], [
    glow('#ff71ce', 26, 0.6), fill(gradient(['#ff71ce', '#b967ff', '#01cdfe'], 100)), post('scanlines', { amount: 0.14, period: 4 }, 0.5), post('aberration', { amount: 2 }, 0.4),
  ], warp('textArchUp', 0.5), ['vaporwave', 'aesthetic']),
  definePreset('acid-chrome', 'Acid Chrome', 'synthwave', ['#e8ffe8', '#39ff14', '#0d3b0d', '#00e5ff'], [
    shadow('#071408', 10, 8, 0.6), fill(ramp('chrome-ii')), post('aberration', { amount: 3 }, 0.6), post('glitch', { amount: 0.2 }, 0.4),
  ], warp('textInflate', 0.5, 0.6), ['acid', 'rave']),
  definePreset('vhs-title-card', 'VHS Title Card', 'synthwave', ['#ffffff', '#00e5ff', '#ff00a0', '#1a1a2e'], [
    // White card lettering needs a solid keyline before it can sit on a light ground; the cyan
    // and magenta plates still supply the tracking error outside it.
    vhsShadow('#00e5ff', 90), vhsShadow('#ff00a0', 270), fill(solid('#f4f6ff')), stroke(3, '#0b0c12'),
  ], warp('textSlantUp', 0.3), ['vhs', 'title']),
  definePreset('arcade-cabinet', 'Arcade Cabinet', 'synthwave', ['#ff00a0', '#ffffff', '#ffe600', '#14061f'], [
    glow('#ff00a0', 30, 0.75), fill(gradient(['#ffe600', '#ff5e00', '#ff00a0'], 100)), stroke(6, '#ff00a0'), stroke(2, '#ffffff'),
  ], warp('textWave1', 0.22), ['arcade', 'neon']),
  definePreset('aurora-borealis', 'Aurora Borealis', 'synthwave', ['#39ffb8', '#1a9d6e', '#6ec7ff', '#a06eff'], [
    glow('#39ffb8', 32, 0.5), glow('#a06eff', 20, 0.38),
    fill(gradient(['#0d6b4f', '#39ffb8', '#5cf2d8', '#6ec7ff', '#a06eff'], 90)),
    innerGlow('#cfffe8', 9, 0.5), satin('#6ec7ff', 0.35), stroke(1, '#0a3d2e'),
  ], warp('textWave1', 0.32), ['aurora', 'nature', 'northern-lights'],
  [{ id: 'aurora-undulate', kind: 'waveUndulate', enabled: true, duration: 6, params: {}, seed: 2024 }]),

  definePreset('sticker-bomb', 'Sticker Bomb', 'nineties', ['#ffdd00', '#ffffff', '#1a1a2e', '#ff4757'], [
    shadow('#1a1a2e', 9, 0, 1), fill(gradient(['#ffdd00', '#ff4757'], 120)), stroke(9, '#ffffff'), stroke(2, '#1a1a2e'),
  ], warp('textWave2', 0.24), ['sticker', 'bold']),
  definePreset('caution-tape', 'Caution Tape', 'nineties', ['#ffd400', '#111111', '#fff3b0', '#5c4a00'], [
    shadow('#000000', 8, 3, 0.75), fill(gradient(['#ffd400', '#ffd400', '#111111', '#ffd400'], 45)), bevel(6, 'inner', 160), stroke(2, '#111111'),
  ], warp('textSlantUp', 0.45), ['caution', 'hazard']),
  definePreset('pop-art', 'Pop Art', 'nineties', ['#ffd400', '#e0241c', '#000000', '#ffffff'], [
    shadow('#000000', 9, 1, 0.95), fill(solid('#ffd400')), texture('halftone', 0.3), stroke(6, '#000000'),
  ], warp('textArchUp', 0.32), ['comic', 'pop-art', 'halftone']),

  definePreset('jelly', 'Jelly', 'y2k', ['#ff8ac6', '#ffffff', '#c2185b', '#ffd9ec'], [
    shadow('#a1164f', 8, 12, 0.4), fill(solid('#ff8ac6', 0.72)), bevel(22, 'pillow', 200), innerGlow('#ffffff', 16, 0.8),
  ], warp('textInflate', 0.8, 0.65), ['jelly', 'squish']),
  definePreset('disco-fever', 'Disco Fever', 'y2k', ['#ff6ec7', '#6ec7ff', '#fff36e', '#6effb8'], [
    glow('#ffffff', 20, 0.5), fill(gradient(['#ff6ec7', '#6ec7ff', '#6effb8', '#fff36e'], 45)), bevel(10), stroke(2, '#ffffff'),
  ], none(), ['disco', 'animated'], [{ id: 'disco-hue', kind: 'hueCycle', enabled: true, duration: 4, params: {}, seed: 77 }]),

  definePreset('deep-fried', 'Deep Fried', 'texture', ['#ff5e00', '#ffe600', '#ff0000', '#3d0c02'], [
    shadow('#2b0a02', 10, 6, 0.7), fill(gradient(['#ffe600', '#ff5e00', '#ff0000'], 100)), post('grain', { amount: 0.3 }, 0.7), post('halftone', { frequency: 7 }, 0.35),
  ], warp('textWave4', 0.3), ['fried', 'meme']),
  definePreset('blueprint', 'Blueprint', 'texture', ['#123a6d', '#ffffff', '#0a2242', '#3d6fa8'], [
    fill(solid('#123a6d')), stroke(1.5, '#ffffff'), post('scanlines', { amount: 0.1, period: 6 }, 0.35),
  ], none(), ['blueprint', 'technical']),
  definePreset('rusty-sign', 'Rusty Sign', 'texture', ['#8a4b1f', '#d9813a', '#3d1f08', '#c9a227'], [
    fill(ramp('mahogany')), texture('noise', 0.3), bevel(9, 'inner', 150), innerShadow('#2e1504', 6, 10, 0.6),
  ], warp('textDeflate', 0.4), ['rust', 'vintage']),

  definePreset('bitmap-ink', 'Bitmap Ink', 'texture', ['#ffffff', '#b9bec7', '#4c515c', '#0a0c11'], [
    // Everything ahead of the dither exists to hand it a smooth tonal range to chew on: a
    // full-length value ramp, a hard chisel that shades the stems, and an offset shadow. The
    // dither then has to fake all of it out of two levels, which is where the pattern lives. The
    // hard black keyline is what keeps the letterform readable once the interior turns to stipple.
    shadow('#000000', 10, 16, 0.95), fill(gradient(['#ffffff', '#a4aab4', '#1b1f27'], 168)),
    chiselBevel(15, 320), stroke(3, '#05070b'), dither(2, 8, 2),
  ], none(), ['dither', 'one-bit', 'bitmap', 'mono']),
  definePreset('ditherpunk', 'Ditherpunk', 'texture', ['#08f7fe', '#ff2fd0', '#2b1a6b', '#05010f'], [
    glow('#00e5ff', 26, 0.85), fill(gradient(['#ffffff', '#ff2fd0', '#5b1e9e'], 160)),
    bevel(16, 'pillow', 200), stroke(2.5, '#06121f'), dither(2, 4, 2),
  ], warp('textSlantUp', 0.3), ['dither', 'one-bit', 'cyberpunk', 'duotone']),
  definePreset('dot-matrix', 'Dot Matrix', 'texture', ['#cfe36b', '#9bbc0f', '#306230', '#0f380f'], [
    fill(gradient(['#cfe36b', '#9bbc0f', '#306230'], 172)), bevel(12, 'inner', 170),
    stroke(3, '#0f380f'), dither(3, 4, 3), post('scanlines', { amount: 0.4, period: 3 }, 0.6),
  ], none(), ['dither', 'lcd', 'handheld', 'retro']),
  definePreset('topo-survey', 'Topo Survey', 'texture', ['#c8f5b0', '#1d5c46', '#0b241d', '#e9f7cf'], [
    // Unclipped, so the rings keep going past the letters and the word reads as an island. The
    // wide soft shadow is what the outer rings sit on: contours are drawn in white, so without a
    // dark ground behind them the ring field would disappear on a pale page.
    shadow('#04140f', 0, 34, 0.8), fill(gradient(['#1d5c46', '#123a2f', '#0b241d'], 168)),
    topography(1, 'screen', 0.85, false), innerGlow('#9de8a8', 14, 0.28), stroke(2, '#c8f5b0'),
  ], none(), ['topographic', 'map', 'contour', 'cartography']),
  definePreset('sonar-ping', 'Sonar Ping', 'texture', ['#5ffbf1', '#0a3a5c', '#03121f', '#b6fff9'], [
    shadow('#01080f', 0, 30, 0.8), glow('#12d6ff', 16, 0.5),
    fill(gradient(['#0d4a6e', '#062a44', '#03121f'], 168)),
    topography(0.75, 'linear-dodge', 0.8, false), stroke(1.5, '#5ffbf1'),
  ], none(), ['topographic', 'sonar', 'radar', 'depth']),
  definePreset('strata', 'Strata', 'texture', ['#f0b978', '#a8511f', '#5a2410', '#1f0c04'], [
    // Clipped instead, and tight: the rings stop being a map and start reading as cut layers, the
    // way a laser-cut terrain model steps down. Contours are white, so the fill has to stay dark
    // enough for them to register -- a pale sandstone would swallow every line.
    shadow('#150803', 12, 14, 0.65), fill(gradient(['#f0b978', '#a8511f', '#3a1608'], 168)),
    bevel(13, 'inner', 200), topography(0.9, 'screen', 0.7), innerShadow('#251004', 5, 9, 0.55),
    stroke(2, '#1f0c04'),
  ], none(), ['topographic', 'strata', 'layered', 'terrain']),
  definePreset('riso-duotone', 'Riso Duotone', 'texture', ['#ff48b0', '#0f6fd0', '#3a1a6e', '#ffe9f4'], [
    // Fluoro pink over blue is the canonical riso pairing. The face is held just under full
    // opacity so the blue plate reads through it as a cast rather than being covered outright --
    // ink is not paint, it does not hide what is under it.
    inkPlate('#0f6fd0', 7, 205), fill(solid('#ff48b0', 0.86)), mottle(1, 'screen', 0.42),
    texture('grain', 0.16),
  ], none(), ['riso', 'duotone', 'print', 'zine']),
  definePreset('overprint', 'Overprint', 'texture', ['#ffd400', '#ff48b0', '#0f6fd0', '#2a1240'], [
    // Three drums, three registrations, one word. Every pair of plates multiplies into a fourth
    // and fifth colour that appears nowhere in the palette -- which is the trick riso printers
    // use to get six colours out of three inks.
    inkPlate('#0f6fd0', 8, 195), inkPlate('#ffd400', 8, 15), fill(solid('#ff48b0', 0.72)),
    mottle(0.8, 'screen', 0.36), texture('grain', 0.18),
  ], none(), ['riso', 'overprint', 'print', 'cmyk']),
  definePreset('wash-ink', 'Wash Ink', 'texture', ['#f2f7ff', '#4a86c8', '#123a63', '#04101f'], [
    // Same mottle turned up and pushed toward the edges: pigment pooling at the rim of a brush
    // stroke while the middle dries thin.
    shadow('#03101d', 8, 12, 0.5), fill(gradient(['#eaf4ff', '#5f9ad6', '#123a63'], 168)),
    mottle(1.7, 'overlay', 0.9), innerGlow('#0b2a4a', 16, 0.45), texture('grain', 0.12),
  ], none(), ['ink', 'watercolour', 'wash', 'organic']),
  definePreset('liquid-glass', 'Liquid Glass', 'dimensional', ['#ffffff', '#cfe6f7', '#5f7d94', '#101922'], [
    // A glass letter is almost entirely edge. The body carries enough blue tint to register on a
    // light page, and a cool outer rim under a narrow white glint gives the edge a readable
    // contour instead of a white line that vanished on white. Dispersion says "refracting"
    // rather than "shiny".
    shadow('#08121c', 16, 26, 0.42), fill(solid('#cfe4f2', 0.72)), pillowBevel(26, 300, '#ffffff'),
    innerGlow('#ffffff', 9, 0.85), satin('#9fd4ff', 0.3),
    stroke(4.5, '#33627e'), stroke(1.4, '#ffffff'),
    dispersion(3, 0.55),
  ], none(), ['glass', 'translucent', 'liquid', 'refraction']),
  definePreset('prism-glass', 'Prism Glass', 'dimensional', ['#ff7ae0', '#7affd8', '#7ab8ff', '#0b0f1c'], [
    // Same construction, dispersion pushed until the fringe becomes the subject. A violet outer
    // edge under the white glint holds the shape on pale grounds where the iridescent fill alone
    // washed out.
    shadow('#05070f', 12, 24, 0.5),
    glow('#8affe0', 22, 0.4), fill(solid('#dbe9f7', 0.68)), pillowBevel(24, 320, '#ffffff'),
    innerGlow('#ffd7f5', 12, 0.7), stroke(4.5, '#59448f'), stroke(1.4, '#ffffff'),
    dispersion(9, 0.9),
  ], none(), ['glass', 'prism', 'iridescent', 'dispersion']),
  definePreset('frosted-ice', 'Frosted Ice', 'dimensional', ['#eaf7ff', '#a7d8f0', '#4d7f9e', '#0d1c26'], [
    // Frost is glass that scatters instead of transmitting, so the body carries more tint and a
    // fine noise, and the dispersion drops to the barest fringe. A blue-grey rim under the white
    // edge keeps the ice readable on a bright page.
    shadow('#061019', 14, 22, 0.45), fill(gradient(['#e8f7ff', '#9ad2ee', '#4f88ab'], 168)),
    pillowBevel(22, 260, '#ffffff'), texture('noise', 0.22), innerGlow('#ffffff', 14, 0.6),
    stroke(4.5, '#24506f'), stroke(1.4, '#e6f6ff'), dispersion(2, 0.35),
  ], none(), ['glass', 'ice', 'frost', 'winter']),
  definePreset('pixel-arcade', 'Pixel Arcade', 'nineties', ['#ffe14d', '#ff5e00', '#d81159', '#1b0f2b'], [
    // The stack ahead of the block pass is deliberately ordinary -- a ramp, an outline, a hard
    // offset shadow. Quantising the whole finished thing at once is what makes it read as a
    // sprite rather than as a smooth letter with a mosaic filter on top.
    shadow('#1b0f2b', 10, 0, 1), fill(gradient(['#ffe14d', '#ff8a00', '#d81159'], 168)),
    stroke(5, '#1b0f2b'), pixelate(6), post('scanlines', { amount: 0.3, period: 3 }, 0.45),
  ], none(), ['pixel', '8-bit', 'sprite', 'arcade']),
  definePreset('bitcrush', 'Bitcrush', 'nineties', ['#00ffc8', '#7a5cff', '#ff2bd6', '#05030f'], [
    glow('#7a5cff', 26, 0.7), fill(gradient(['#00ffc8', '#3ea7ff', '#ff2bd6'], 140)),
    bevel(14, 'inner', 200), stroke(3, '#120a2b'), pixelate(8),
  ], warp('textSlantUp', 0.28), ['pixel', 'lo-fi', 'mosaic', 'glitch']),
  definePreset('pixel-chrome', 'Pixel Chrome', 'nineties', ['#fcffff', '#8da9bc', '#13253c', '#0b0d12'], [
    // Chrome is the library's signature look and it is built entirely out of smooth tonal
    // transitions, so putting it through the block pass is the sharpest demonstration of what the
    // effect does: the ramp survives as a stepped palette instead of a gradient.
    shadow('#05070c', 9, 6, 0.8), fill(ramp('chrome')), bevel(9, 'inner', 150),
    stroke(3, '#0b0d12'), pixelate(6),
  ], none(), ['pixel', 'chrome', 'demoscene', 'retro']),
  definePreset('cross-polar-crystal', 'Cross-Polar Crystal', 'texture', ['#ff4f9a', '#ffd76a', '#5ff2cf', '#6a63ff'], [
    shadow('#090713', 12, 8, 0.58),
    glow('#7868ff', 12, 0.24),
    extrude(14, '#17152f', 52),
    fill(gradient(['#171126', '#ff4f9a', '#ffd76a', '#5ff2cf', '#4676ff', '#bd4bff', '#171126'], 28, 'angular')),
    texture('crystal', 0.86, 1.05, 11),
    innerShadow('#090713', 3, 4, 0.48),
    bevel(6, 'inner', 170, 'chiselHard'),
    stroke(2, '#080711'),
    post('grain', { amount: 0.07 }, 0.22),
  ], warp('textStop', 0.32, 0.52), ['crystal', 'mineral', 'petrographic', 'microscope', 'birefringent', 'interference', 'thin-section']),
  definePreset('satin-stitch-sampler', 'Satin Stitch Sampler', 'texture', ['#65132f', '#ed4165', '#ffd2a1', '#173e46'], [
    shadow('#2a1022', 7, 8, 0.48),
    fill(gradient(['#65132f', '#ed4165', '#ffd2a1', '#ed4165', '#65132f'], 108)),
    texture('stitch', 0.72, 0.82, -18),
    satin('#ffd6a3', 0.16),
    bevel(10, 'pillow', 145),
    innerGlow('#ffe4bb', 4, 0.32),
    stroke(8, '#173e46'),
    stroke(3, '#f2c66d'),
  ], warp('textCurveDown', 0.14, 0.42), ['embroidery', 'satin-stitch', 'thread', 'fiber', 'needlework', 'sampler', 'textile', 'handmade']),
  definePreset('candy-cane', 'Candy Cane', 'sweets', ['#ff2e4d', '#ffffff', '#ff9db0', '#b31236'], [
    shadow('#7a1028', 8, 7, 0.45), fill(stripes(['#ff2e4d', '#ffffff'], 45, 9)), bevel(7, 'inner', 150),
    innerGlow('#ffffff', 9, 0.55),
  ], warp('textArchUp', 0.38), ['candy', 'stripes', 'christmas']),
  definePreset('cotton-candy', 'Cotton Candy', 'sweets', ['#ffd1ec', '#ff9ec7', '#b8a8ff', '#ffffff'], [
    glow('#ff9ec7', 18, 0.4), shadow('#d98ab5', 8, 10, 0.35), fill(gradient(['#ffd1ec', '#ff9ec7', '#b8a8ff'])),
    texture('grain', 0.42), innerGlow('#ffffff', 10, 0.5),
  ], warp('textInflate', 0.6, 0.7), ['candy', 'pastel', 'fluffy']),
  definePreset('gumdrop', 'Gumdrop', 'sweets', ['#ff5fa2', '#c2185b', '#ffffff', '#ff9ec7'], [
    shadow('#8f174c', 8, 10, 0.45), fill(gradient(['#ffffff', '#ff9ec7', '#d61f69'], 0, 'radial')),
    bevel(20, 'pillow', 210), innerGlow('#ffffff', 13, 0.75), satin('#ffffff', 0.3),
  ], warp('textInflate', 0.72, 0.7), ['candy', 'jelly', 'gloss']),
  definePreset('bubblegum-blow', 'Bubblegum Blow', 'sweets', ['#ff4fa0', '#ff9ec7', '#ffffff', '#c2185b'], [
    shadow('#8f174c', 6, 8, 0.4), fill(gradient(['#ffffff', '#ff8fc0', '#ff2e88'])), bevel(22, 'pillow', 220),
    innerGlow('#ffffff', 16, 0.85), texture('halftone', 0.18),
  ], warp('textInflate', 0.9, 0.75), ['candy', 'bubble', 'animated'], [
    { id: 'bubblegum-pulse', kind: 'pulse', enabled: true, duration: 1.6, params: { amount: 0.07 }, seed: 11 },
  ]),
  definePreset('lollipop', 'Lollipop', 'sweets', ['#ff2e63', '#ffe600', '#39ff14', '#00e5ff'], [
    // A tall arch keeps the swirled rainbow readable as a word. The full circle mapping wrapped
    // the whole line around a ring and overlapped its own letters into an unreadable loop.
    shadow('#5c0f2e', 7, 8, 0.45), fill(gradient(['#ff2e63', '#ff9f1c', '#ffe600', '#39ff14', '#00e5ff', '#a84dff'], 0, 'angular')),
    bevel(8, 'inner', 170), innerGlow('#ffffff', 9, 0.65), stroke(4.5, '#3a1230'), stroke(1.6, '#ffffff'),
  ], warp('textArchUp', 0.86, 0.72), ['candy', 'rainbow', 'swirl', 'animated'], [
    { id: 'lollipop-hue', kind: 'hueCycle', enabled: true, duration: 4, params: {}, seed: 77 },
  ]),
  definePreset('licorice', 'Licorice Twist', 'sweets', ['#1a1a1c', '#000000', '#8a1538', '#3a0d14'], [
    shadow('#000000', 6, 5, 0.5), fill(gradient(['#2a2a2e', '#000000'])), chiselBevel(8, 160),
    satin('#8a1538', 0.45), stroke(1, '#3a3a40'),
  ], warp('textWave4', 0.5, 0.55), ['candy', 'black', 'twist']),
  definePreset('chocolate-bar', 'Chocolate Bar', 'sweets', ['#7a4a22', '#4a2410', '#c78b4a', '#241004'], [
    shadow('#180a03', 10, 8, 0.55), fill(gradient(['#b06b2e', '#6b3a16', '#3a1d08'])), texture('weave', 0.4),
    bevel(7, 'inner', 180), innerShadow('#241004', 4, 6, 0.5), satin('#ffd9a0', 0.22),
  ], warp('textDeflate', 0.3), ['chocolate', 'dessert', 'squares']),
  definePreset('peppermint', 'Peppermint', 'sweets', ['#ffffff', '#ff2e4d', '#ffb3c0', '#b31236'], [
    shadow('#7a1028', 7, 7, 0.4), fill(stripes(['#ffffff', '#ff2e4d'], 0, 10, 4, 'angular')), bevel(7, 'inner', 150),
    innerGlow('#ffffff', 8, 0.5),
  ], none(), ['candy', 'mint', 'holiday']),
  definePreset('blood-drip', 'Blood Drip', 'spooky', ['#8a0a12', '#d31c2e', '#4a0508', '#5c0508'], [
    shadow('#2b0406', 6, 4, 0.75), fill(gradient(['#d31c2e', '#8a0a12', '#4a0508'])), bevel(8, 'pillow', 170),
    innerGlow('#8a0a12', 10, 0.5), post('aberration', { amount: 2 }, 0.35),
  ], warp('textCanDown', 0.42), ['blood', 'drip', 'halloween']),
  definePreset('ghost', 'Ghost', 'spooky', ['#eaf0ff', '#b9c8ff', '#ffffff', '#5c6aa8'], [
    // Still translucent, but tinted enough to show on a pale page, with a cool spectral rim where
    // the white outline used to disappear.
    glow('#aab8ff', 22, 0.55), shadow('#3a4268', 8, 8, 0.3), fill(solid('#eaf0ff', 0.86)), satin('#7d8fd4', 0.5),
    stroke(4, '#5967a3'),
  ], warp('textWave1', 0.5, 0.6), ['ghost', 'spectral'], [
    { id: 'ghost-flicker', kind: 'neonFlicker', enabled: true, duration: 1.6, params: {}, seed: 13 },
  ]),
  definePreset('gravestone', 'Gravestone', 'spooky', ['#8f96a3', '#5a606b', '#3a3f47', '#2e7d32'], [
    shadow('#15171b', 10, 6, 0.6), fill(gradient(['#aab0bc', '#6e747e', '#454a52'])), texture('noise', 0.3),
    bevel(9, 'emboss', 150), innerShadow('#1c1f24', 5, 8, 0.6), satin('#3a7d3f', 0.2),
  ], warp('textArchUp', 0.5), ['stone', 'grave', 'moss']),
  definePreset('toxic-slime', 'Toxic Slime', 'spooky', ['#39ff14', '#0d5c0a', '#b6ff9c', '#1a1a1a'], [
    glow('#39ff14', 26, 0.6), shadow('#0a2e08', 6, 6, 0.5), fill(gradient(['#b6ff9c', '#39ff14', '#0d5c0a'])),
    bevel(14, 'pillow', 190), innerGlow('#d6ffc8', 12, 0.7), post('aberration', { amount: 2 }, 0.4),
  ], warp('textInflate', 0.85, 0.7), ['slime', 'toxic', 'glow']),
  definePreset('pumpkin-carve', 'Pumpkin Carve', 'spooky', ['#ff8c1a', '#e05a00', '#ffd9a0', '#5c2400'], [
    glow('#ff9d2e', 20, 0.55), shadow('#3a1700', 8, 8, 0.55), fill(gradient(['#ffb35c', '#ff8c1a', '#d45700'])),
    chiselBevel(8, 170), innerShadow('#4a1c00', 6, 10, 0.6), innerGlow('#ffd9a0', 8, 0.5),
  ], warp('textArchDown', 0.42), ['pumpkin', 'jack', 'carve']),
  definePreset('vampire', 'Vampire', 'spooky', ['#1a0508', '#4a0a12', '#8a1538', '#000000'], [
    glow('#8a1538', 16, 0.4), shadow('#000000', 8, 6, 0.7), fill(gradient(['#3a0d14', '#1a0508', '#000000'])),
    satin('#8a1538', 0.55), chiselBevel(7, 180), innerShadow('#000000', 4, 6, 0.6),
  ], warp('textSlantUp', 0.3), ['vampire', 'dark', 'fang']),
  definePreset('witchcraft', 'Witchcraft', 'spooky', ['#6a2eff', '#a84dff', '#1a0533', '#e5d9ff'], [
    glow('#a84dff', 26, 0.6), shadow('#12021f', 8, 8, 0.6), fill(gradient(['#a84dff', '#5a1fd6', '#1a0533'], 35)),
    satin('#e5d9ff', 0.4), post('glitch', { amount: 0.18 }, 0.4),
  ], warp('textDoubleWave1', 0.5, 0.6), ['witch', 'magic', 'coven'], [
    { id: 'witch-flicker', kind: 'neonFlicker', enabled: true, duration: 1.3, params: {}, seed: 42 },
  ]),
  definePreset('zombie', 'Zombie', 'spooky', ['#7a8f4a', '#4a5c28', '#1e2610', '#2b3a14'], [
    shadow('#0f1408', 8, 6, 0.65), fill(gradient(['#9caf66', '#6b8238', '#39441c'])), texture('grain', 0.35),
    innerShadow('#141a08', 5, 8, 0.6), post('grain', { amount: 0.16 }, 0.4),
  ], warp('textDeflate', 0.5), ['zombie', 'rotten', 'undead']),
  definePreset('aurora', 'Aurora', 'cosmic', ['#39ff88', '#7dffd6', '#6a4dff', '#0d1b2a'], [
    glow('#39ff88', 24, 0.5), shadow('#07130d', 8, 8, 0.5), fill(gradient(['#7dffd6', '#39ff88', '#1b6a4d', '#6a4dff'])),
    satin('#b3ffd6', 0.35), innerGlow('#d6fff0', 10, 0.5),
  ], warp('textWave1', 0.55, 0.6), ['aurora', 'space', 'northern']),
  definePreset('nebula', 'Nebula', 'cosmic', ['#ff6ec7', '#a84dff', '#3d1a6a', '#0a0a1f'], [
    glow('#a84dff', 30, 0.6), shadow('#0a0614', 10, 8, 0.6), fill(gradient(['#ff9ec7', '#c86bff', '#5a1fd6', '#1a0533'], 0, 'radial')),
    texture('grain', 0.35), innerGlow('#ffd6f0', 12, 0.6), satin('#e5d9ff', 0.3),
  ], warp('textInflate', 0.6, 0.7), ['nebula', 'galaxy', 'space'], [
    { id: 'nebula-hue', kind: 'hueCycle', enabled: true, duration: 6, params: {}, seed: 21 },
  ]),
  definePreset('comet', 'Comet Trail', 'cosmic', ['#ffffff', '#ffd166', '#4d6bff', '#0a0a1f'], [
    shadow('#050a1f', 8, 6, 0.6), extrude(46, '#2a3f8a', 200), fill(gradient(['#ffffff', '#ffd166', '#6a8aff'])),
    glow('#ffd166', 18, 0.55), stroke(2, '#ffffff'),
  ], warp('textSlantUp', 0.5), ['comet', 'meteor', 'trail']),
  definePreset('solar-flare', 'Solar Flare', 'cosmic', ['#fff3a0', '#ff9f1c', '#ff3d2e', '#5c0a00'], [
    glow('#ffb84d', 30, 0.7), shadow('#3a0a00', 8, 8, 0.5), fill(gradient(['#fff3a0', '#ffb84d', '#ff6a1a', '#c62800'])),
    bevel(10, 'pillow', 180), innerGlow('#fff3a0', 12, 0.7), post('aberration', { amount: 3 }, 0.5),
  ], warp('textInflate', 0.7, 0.7), ['sun', 'solar', 'flare']),
  definePreset('galaxy-spiral', 'Galaxy Spiral', 'cosmic', ['#ff6ec7', '#6ec7ff', '#6a4dff', '#0d0d2b'], [
    // A rolling wave suggests a spiral arm without folding the word around a full circle; the
    // angular gradient scroll is what makes the colour drift like a turning galaxy.
    glow('#6ec7ff', 26, 0.55), shadow('#06061a', 9, 7, 0.6), fill(gradient(['#ff6ec7', '#a84dff', '#3a2fd6', '#6ec7ff', '#ff6ec7'], 0, 'angular')),
    satin('#ffffff', 0.4), texture('grain', 0.2), stroke(1.5, '#c9b8ff'),
  ], warp('textWave2', 0.55, 0.62), ['galaxy', 'spiral', 'vortex'], [
    { id: 'galaxy-spin', kind: 'rainbowScroll', enabled: true, duration: 5, params: {}, seed: 55 },
  ]),
  definePreset('black-hole', 'Black Hole', 'cosmic', ['#ffffff', '#ffd166', '#6a4dff', '#000000'], [
    // Gravity squeezes the waist of the word instead of mapping it onto a ring, so the gold rim
    // and event-horizon glow frame legible letters.
    glow('#ffd166', 22, 0.6), glow('#a84dff', 12, 0.5), fill(solid('#0a0a14')), stroke(3, '#ffd166'),
    post('aberration', { amount: 4 }, 0.6), post('scanlines', { amount: 0.12, period: 4 }, 0.4),
  ], warp('textDeflate', 0.62, 0.68), ['black', 'hole', 'event']),
  definePreset('red-giant', 'Red Giant', 'cosmic', ['#ffb36b', '#ff5a3c', '#b3002d', '#3d0014'], [
    glow('#ff5a3c', 28, 0.65), shadow('#2a0008', 9, 8, 0.55), fill(gradient(['#ffc9a0', '#ff7a4d', '#d6153a', '#6a0018'])),
    chiselBevel(9, 180), innerGlow('#ffd9a0', 10, 0.55), post('grain', { amount: 0.12 }, 0.4),
  ], warp('textDeflate', 0.45), ['star', 'giant', 'space']),
  definePreset('starfield', 'Starfield', 'cosmic', ['#ffffff', '#ffd166', '#aab8ff', '#0a0a1f'], [
    // Night-sky body with the halftone grid screened on as stars; the old near-white face and
    // white dots turned into a pale smudge on a transparent or light ground.
    glow('#ffd166', 18, 0.5), shadow('#05050f', 8, 8, 0.6),
    fill(gradient(['#3b4a86', '#1b2350', '#070a1e'], 168)),
    Object.assign(texture('halftone', 0.7), { blendMode: 'screen' as const }),
    stroke(1.5, '#c9d4ff'), innerGlow('#ffffff', 8, 0.45), post('grain', { amount: 0.2 }, 0.5),
  ], warp('textWave4', 0.3), ['stars', 'night', 'sky'], [
    { id: 'starfield-sparkle', kind: 'sparkle', enabled: true, duration: 2, params: { amount: 20 }, seed: 99 },
  ]),
  definePreset('magma-fissure', 'Magma Fissure', 'texture', ['#ff6a00', '#3d1505', '#0a0302', '#ff2a00'], [
    // Cooled rock lit from within: a near-black gradient body with the heat arriving entirely
    // through the inner glow, so the light reads as coming up through cracks rather than off the
    // surface. Distinct from `molten-core`, which is the same material seen as depth-keyed bands.
    shadow('#1a0202', 12, 14, 0.6), glow('#ff2a00', 34, 0.55),
    fill(gradient(['#3d1505', '#1a0a05', '#0a0302'])), innerGlow('#ff7a00', 16, 0.9),
    satin('#ff4500', 0.4), texture('grain', 0.22),
  ], warp('textDeflate', 0.42), ['molten', 'lava', 'magma']),
  definePreset('thermal-camera', 'Thermal Camera', 'texture', ['#fb9a06', '#cf4446', '#4a0c6b', '#fcffa4'], [
    glow('#fb9a06', 14, 0.35),
    fill(gradient(['#000004', '#1b0c41', '#4a0c6b', '#781c6d', '#a52c60', '#cf4446', '#ed6925', '#fb9a06', '#f7d13d', '#fcffa4'])),
    bevel(4, 'inner', 80),
    post('scanlines', { amount: 0.18, period: 5 }, 0.4),
    post('grain', { amount: 0.1 }, 0.3),
  ], none(), ['thermal', 'heatmap', 'inferno']),
  definePreset('thermal-ironbow', 'Thermal Ironbow', 'texture', ['#fffbe8', '#ff6a00', '#d61a6e', '#2a0a4a'], [
    // Ironbow, the palette every thermal camera ships with: violet at the cold rim through
    // magenta and orange to a white-hot core. Bands run largest to smallest so the narrowest
    // ends up nearest the outline.
    glow('#31106b', 30, 0.6), fill(solid('#fffbe8')),
    heatBand('#ffd400', 20), heatBand('#ff6a00', 13), heatBand('#d61a6e', 8), heatBand('#3d1178', 4),
  ], none(), ['thermal', 'infrared', 'heatmap', 'false-colour']),
  definePreset('molten-core', 'Molten Core', 'texture', ['#fff4c2', '#ff9a1f', '#c1230a', '#1a0a06'], [
    // The same ramp read as material rather than as data: a near-black crust at the rim over a
    // white-hot interior, which is what cooling lava looks like. A wide orange glow does the heat
    // haze and the noise breaks the crust up.
    glow('#ff5a00', 26, 0.8), fill(solid('#fff4c2')),
    heatBand('#ffb02e', 18), heatBand('#e8480d', 11), heatBand('#7d1204', 6), heatBand('#180703', 3),
    texture('noise', 0.24),
  ], warp('textInflate', 0.35, 0.6), ['fire', 'lava', 'burning', 'molten']),
  definePreset('night-vision', 'Night Vision', 'texture', ['#c8ffd0', '#3dff6a', '#0d5c23', '#02120a'], [
    // An image intensifier, not a heat map: one phosphor colour, bloom well past the subject, and
    // the sensor noise and line structure that come with amplifying almost no light at all.
    glow('#2dff6a', 22, 0.85), fill(solid('#b6ffc4')),
    heatBand('#37e46a', 12), heatBand('#0c5c23', 5),
    post('scanlines', { amount: 0.32, period: 3 }, 0.55), post('grain', { amount: 0.5 }, 0.6),
  ], none(), ['thermal', 'phosphor', 'optics', 'green']),
  definePreset('comic-pow', 'Comic Pow!', 'nineties', ['#ffd400', '#111111', '#d00000', '#fff9c4'], [
    shadow('#d00000', 11, 0.5, 0.95), fill(gradient(['#fff36e', '#ffd400', '#f7a500'], 100)), stroke(8, '#111111'), post('halftone', { frequency: 6 }, 0.32),
  ], warp('textArchUp', 0.28), ['comic', 'pop-art', 'halftone']),
  // Lava in motion, off the Office `fire` ramp, with a specular sweep for the crawl. The other two
  // fire styles are both still: this is the one that flows.
  definePreset('lava-flow', 'Lava Flow', 'texture', ['#fff1bd', '#f59c37', '#9b3037', '#481f33'], [
    shadow('#2b0a02', 10, 8, 0.6), glow('#ff5e00', 30, 0.7), fill(ramp('fire')), bevel(8, 'inner', 110), texture('grain', 0.18),
  ], warp('textDeflateInflate', 0.45), ['lava', 'fire', 'animated'], [
    { id: 'molten-flow', kind: 'specularSweep', enabled: true, duration: 6, params: {}, seed: 5 },
  ]),
  // The only aurora that drifts in hue as well as shape; `aurora` in the cosmic set is the still
  // one and `aurora-borealis` is the detailed static build.
  definePreset('aurora-drift', 'Aurora Drift', 'synthwave', ['#07223f', '#12c48a', '#9a6bff', '#7dffb2'], [
    glow('#b967ff', 22, 0.35), glow('#7dffb2', 16, 0.4), fill(gradient(['#07223f', '#0b5a52', '#12c48a', '#9a6bff'], 100)), innerGlow('#c9ffe9', 10, 0.4),
  ], warp('textWave2', 0.4), ['aurora', 'northern-lights', 'animated'], [
    { id: 'aurora-hue', kind: 'hueCycle', enabled: true, duration: 9, params: {}, seed: 21 },
    { id: 'aurora-ripple', kind: 'waveUndulate', enabled: true, duration: 5, params: { amount: 0.12 }, seed: 22 },
  ]),
  definePreset('slime-time', 'Slime Time', 'nineties', ['#c9ff4a', '#12a02e', '#083f16', '#eaffb0'], [
    shadow('#0d3b0d', 8, 10, 0.5), fill(gradient(['#c9ff4a', '#4ddb33', '#12a02e', '#0a5c1a'], 100)), bevel(26, 'pillow', 210), innerGlow('#eaffb0', 12, 0.5), stroke(3, '#083f16'),
  ], warp('textInflateBottom', 0.65, 0.6), ['slime', 'goo', 'nickelodeon']),
  definePreset('terminal', 'Terminal', 'texture', ['#46f97f', '#0b3d1a', '#d6ffe0', '#041b0c'], [
    glow('#33ff66', 10, 0.5), fill(solid('#46f97f')), innerGlow('#d6ffe0', 3, 0.3), post('scanlines', { amount: 0.3, period: 3 }, 0.6),
  ], none(), ['crt', 'phosphor', 'matrix', 'animated'], [
    { id: 'terminal-roll', kind: 'scanlineRoll', enabled: true, duration: 4, params: {}, seed: 41 },
  ]),
  definePreset('night-market', 'Night Market', 'synthwave', ['#ff2d55', '#ff9f1c', '#ffe8c8', '#3d0b12'], [
    glow('#ff9f1c', 30, 0.5), glow('#ff2d55', 14, 1), fill(solid('#ffd9a8', 0.55)), stroke(4.5, '#ff5a36'),
  ], none(), ['neon', 'sign', 'flicker', 'animated'], [
    { id: 'night-market-flicker', kind: 'neonFlicker', enabled: true, duration: 2.4, params: {}, seed: 12 },
  ]),

  // ## The friendly 1990s
  //
  // The decade was already represented by its loud half -- the Office relic, the skate deck, the
  // wildstyle piece. This block is the rest of it: the paper cup, the sticker sheet, the school
  // binder, the boardwalk T-shirt. Nothing here needs a new primitive.
  //
  // Two habits recur, and both are period rather than taste. A Memphis-descended graphic never
  // softened an edge, so its shadows are `size` 0 at full opacity -- a flat block of colour offset
  // behind the letter, not a glow. And its outlines come in pairs, a heavy dark band with a thin
  // light keyline drawn over the inside of it, which is what makes a shape read as cut out and
  // laid down rather than drawn in place.
  definePreset('jazz-cup', 'Jazz Cup', 'nineties', ['#ffffff', '#00b2ae', '#6d3f9c', '#1b1b1f'], [
    // The 1992 paper cup: a white ground with a wide teal brushstroke and a thinner purple one
    // crossing it. Two ink plates are exactly that -- one stencil, drifted in two directions,
    // multiplied -- and because the face is opaque the plates survive only as the fringes either
    // side of the letter, which is where the brushwork lives. The mottle is the dry-brush skip.
    inkPlate('#6d3f9c', 17, 200), inkPlate('#00b2ae', 11, 15), fill(solid('#fbfbf8')),
    mottle(0.55, 'multiply', 0.16), texture('grain', 0.12), stroke(2.5, '#1b1b1f'),
  ], warp('textWave2', 0.4), ['jazz', 'solo-cup', 'brushstroke', 'squiggle', 'diner', 'teal', 'purple']),
  definePreset('memphis-confetti', 'Memphis Confetti', 'nineties', ['#5b5bd6', '#ff5fa2', '#3fd0b6', '#ffd93d'], [
    // `memphis-party` is one flat colour in a heavy keyline; this is the same design language with
    // the whole palette in play at once. The halftone is the confetti speckle those patterns
    // scattered between their triangles, and the scroll walks the four colours round the letter.
    shadow('#141433', 20, 0, 1),
    fill(gradient(['#ffd93d', '#ff5fa2', '#3fd0b6', '#5b5bd6'], 35)),
    texture('halftone', 0.22), stroke(7, '#141433'), stroke(2, '#ffffff'),
  ], warp('textWave1', 0.3), ['memphis', 'confetti', 'postmodern', 'geometric', 'party', 'animated'], [
    { id: 'memphis-scroll', kind: 'rainbowScroll', enabled: true, duration: 5, params: {}, seed: 92 },
  ]),
  definePreset('squiggle-scribble', 'Squiggle Scribble', 'nineties', ['#f7f4ea', '#141416', '#ff5fa2', '#3fd0b6'], [
    // The black squiggle block every Memphis sheet printed next to its triangles. Contours are
    // painted white, so `difference` is what turns them into ink on a pale card instead of losing
    // them in it, and clipping them to the letterform is what keeps them a scribble inside a shape
    // rather than the contour map the same pattern draws unclipped in `topo-survey`.
    shadow('#ff5fa2', 10, 0, 1), fill(solid('#f7f4ea')),
    topography(0.75, 'difference', 0.9), stroke(5, '#141416'),
  ], warp('textWave4', 0.26), ['memphis', 'squiggle', 'bacterio', 'doodle', 'scribble']),
  definePreset('acid-smiley', 'Acid Smiley', 'nineties', ['#fff87a', '#ffe11f', '#ffc400', '#141005'], [
    // The rave badge: a domed yellow button on its own fixed light rather than the document's, so
    // the dome reads the same whichever way that points, with a hard keyline and no blur anywhere.
    shadow('#141005', 16, 0, 1), fill(gradient(['#fff87a', '#ffe11f', '#ffc400'], 0, 'radial')),
    pillowBevel(20, 200, '#fffbe0'), innerGlow('#fff7c2', 10, 0.5), stroke(4, '#141005'),
  ], warp('textInflate', 0.62, 0.6), ['smiley', 'acid-house', 'rave', 'button', 'happy', 'animated'], [
    { id: 'smiley-pulse', kind: 'pulse', enabled: true, duration: 1.5, params: { amount: 0.05 }, seed: 90 },
  ]),
  definePreset('bubble-tag', 'Bubble Tag', 'nineties', ['#ffffff', '#3fcdff', '#0a5fc4', '#12123a'], [
    // Bubble letters are the friendly half of the graffiti pair: `graffiti-wildstyle` is all angle
    // and overlap, this is all volume. The pillow bevel and the inflate warp do the swelling; the
    // paired outline and the unblurred shadow are what keep it a marker drawing on a wall rather
    // than a rendered solid.
    shadow('#12123a', 22, 0, 1), fill(gradient(['#ffffff', '#3fcdff', '#0a5fc4'])),
    bevel(26, 'pillow', 210), innerGlow('#ffffff', 11, 0.6),
    stroke(8, '#12123a'), stroke(2.5, '#ffffff'),
  ], warp('textInflate', 0.9, 0.72), ['graffiti', 'bubble-letters', 'tag', 'marker', 'chunky']),
  definePreset('hi-top-fresh', 'Hi-Top Fresh', 'nineties', ['#ff4fd8', '#d59cff', '#3df0e0', '#141024'], [
    // Neon high-tops. The mottle is the print rather than the material: multiplied on a coarse
    // cell it drops broad patches of deeper dye into the gradient and leaves the outline alone,
    // which is how a printed canvas behaves -- the dye varies, the stitching does not.
    shadow('#1b0a2e', 15, 0, 0.95), fill(gradient(['#ff4fd8', '#d59cff', '#3df0e0'], 120)),
    mottle(1.4, 'multiply', 0.26), texture('grain', 0.1),
    stroke(6, '#141024'), stroke(2.5, '#fff36e'),
  ], warp('textSlantUp', 0.5), ['sneakers', 'high-tops', 'print', 'neon', 'streetwear']),
  definePreset('mixtape-label', 'Mixtape Label', 'nineties', ['#fdf6e3', '#d8c08d', '#ff5fa2', '#3a2a1b'], [
    // The paper insert, not the shell. A cream card pressed into its well by the inner shadow,
    // aged with grain, and captioned in the cassette's own teal -- with a highlighter plate run
    // past the line, because nobody labelling a tape ever stayed inside it.
    shadow('#2a1d12', 6, 6, 0.42), inkPlate('#ff5fa2', 12, 340, 0.7),
    fill(gradient(['#fdf6e3', '#efe0bd', '#d8c08d'], 168)),
    texture('grain', 0.24), innerShadow('#6b4f26', 3, 6, 0.4),
    stroke(4, '#3a2a1b'), stroke(1.5, '#38b0ae'),
  ], warp('textSlantUp', 0.22), ['cassette', 'mixtape', 'tape', 'label', 'handwritten', 'analogue']),
  definePreset('floppy-disk', 'Floppy Disk', 'nineties', ['#7fded0', '#25b0a2', '#0f5f5e', '#eef7f4'], [
    // Moulded 3.5" plastic: a shallow inner bevel for the draft angle the mould needed, a fine
    // noise for the matte shell, and a bright hairline standing in for the metal shutter.
    shadow('#0d2a2e', 9, 5, 0.55), fill(gradient(['#7fded0', '#25b0a2', '#0f5f5e'], 150)),
    bevel(9, 'inner', 170), innerShadow('#0f3b3a', 3, 5, 0.4), texture('noise', 0.1),
    stroke(3, '#0b2c2e'), stroke(1.5, '#eef7f4'),
  ], none(), ['floppy', 'disk', 'save', 'computer', 'plastic']),
  definePreset('pizza-party', 'Pizza Party', 'nineties', ['#ffe07f', '#ffc043', '#c1470f', '#fff0b8'], [
    // Melted cheese wants uneven colour, not texture relief, so the mottle multiplies patches of
    // deeper bake into the gradient and the crust arrives entirely through the warm outer keyline.
    shadow('#5c2a06', 9, 4, 0.55), fill(gradient(['#ffe07f', '#ffc043', '#f0982a'], 168)),
    mottle(0.6, 'multiply', 0.3), texture('grain', 0.14), innerGlow('#fff0b8', 8, 0.4),
    stroke(6, '#c1470f'), stroke(2, '#ffe9a8'),
  ], warp('textArchUp', 0.36), ['pizza', 'party', 'snack', 'cheese', 'food']),
  definePreset('zigzag-bolt', 'Zigzag Bolt', 'nineties', ['#ffd21f', '#fff3b0', '#141416', '#ff3fa0'], [
    // The lightning bolt off every clipart sheet of the decade: a chevron silhouette, banded fill,
    // and the flat black offset that always sat under it. Banded rather than flat because a bolt
    // was rarely printed as one colour -- a second, lighter tone stepped across the shape, and the
    // hard-edged stripe pair is that step without a second effect to draw it.
    shadow('#141416', 16, 0, 1), fill(stripes(['#ffd21f', '#fff3b0'], 90, 5)),
    stroke(6, '#141416'), stroke(2.5, '#ff3fa0'),
  ], warp('textChevron', 0.75), ['zigzag', 'lightning', 'bolt', 'chevron', 'memphis']),
  definePreset('grid-lock', 'Grid Lock', 'nineties', ['#fdfdfb', '#131316', '#00cfc1', '#ffe14d'], [
    // Ruled squares on a white card, offset onto a flat teal block. Held well under full strength
    // so the grid stays a tint of the card rather than becoming a second colour on it.
    shadow('#00cfc1', 14, 0, 1), fill(solid('#fdfdfb')), grid(0.4),
    stroke(5, '#131316'), stroke(1.5, '#ffe14d'),
  ], none(), ['grid', 'graph-paper', 'monochrome', 'memphis', 'ruled']),
  definePreset('airbrush-tee', 'Airbrush Tee', 'nineties', ['#ffcf2e', '#ff4f9c', '#7a3fe0', '#0f9fe8'], [
    // The boardwalk T-shirt stall. There is no stroke anywhere in this stack, because a spray gun
    // cannot draw one: every edge is a glow falling off, and the two grains are the paint's own
    // stipple and the overspray that landed on the shirt around it.
    glow('#ff2f8f', 24, 0.5), glow('#1fa8ff', 13, 0.4),
    fill(gradient(['#ffcf2e', '#ff4f9c', '#7a3fe0', '#0f9fe8'], 115)),
    innerGlow('#ffffff', 6, 0.3), texture('grain', 0.3), post('grain', { amount: 0.14 }, 0.4),
  ], warp('textArchUp', 0.44), ['airbrush', 'spray', 'beach', 'tee', 'sunset']),
  definePreset('trapper-keeper', 'Trapper Keeper', 'nineties', ['#ff2f86', '#8a2fff', '#12bcd8', '#ffffff'], [
    // Glossy vinyl in hard diagonal panels, with the white piping that ran round every binder
    // edge. The panels are banded rather than graded on purpose: these covers were printed as flat
    // blocks of colour meeting on a line, and a gradient between the same two inks reads as an
    // airbrush instead. The satin sheen is what separates vinyl from paper, and the reflection is
    // the desk it was slid across; it comes last so the mirrored copy carries the piping with it.
    shadow('#2a0b3d', 10, 8, 0.5), fill(stripes(['#ff2f86', '#12bcd8'], 55, 3)),
    satin('#ffffff', 0.16), bevel(8, 'inner', 110),
    stroke(5, '#2a0b3d'), stroke(3, '#ffffff'), reflection(0.3, 0.22),
  ], none(), ['binder', 'trapper-keeper', 'school', 'vinyl', 'gloss']),
  definePreset('puffy-sticker', 'Puffy Sticker', 'nineties', ['#fff3c2', '#ffb03a', '#ff2f86', '#2b1b3f'], [
    // `sticker-bomb` is the flat die-cut off the sheet; this is the domed one next to it. The wide
    // white stroke is the die-cut border, and the shadow is soft and close rather than offset and
    // hard -- the one place in this block where a blur is right, because a puffy sticker really
    // does stand off the page and cast onto it.
    //
    // Strokes are drawn widest-first for the usual reason, which here means the dark one has to go
    // down before the white: an outside stroke grows outward from the same outline, so a narrow
    // dark one laid second would eat the inner edge of the border instead of ringing it.
    shadow('#2b1b3f', 8, 12, 0.45), fill(gradient(['#fff3c2', '#ffb03a', '#ff2f86'], 120)),
    bevel(24, 'pillow', 200), innerGlow('#ffffff', 10, 0.5), satin('#ffffff', 0.18),
    stroke(13, '#2b1b3f'), stroke(10, '#ffffff'),
  ], warp('textInflate', 0.7, 0.65), ['sticker', 'puffy', 'glossy', 'die-cut', 'scrapbook']),

  // ## Later catalogue additions
  //
  // Invitations, logos and period pastiche that reuse the existing primitives. Every one carries
  // an opaque or strongly tinted body with a readable edge so it still works on a transparent
  // export as well as on a dark poster.
  definePreset('champagne-hologram', 'Champagne Hologram', 'metallic', ['#fff8e3', '#f4d996', '#c49a4a', '#fff3c9'], [
    // Pale gold angular foil with a fine grain that sparkles; the dark state edge keeps the light
    // end of the sweep from vanishing into a pale ground.
    shadow('#3a2a0c', 10, 12, 0.42),
    fill(gradient(['#fffdf2', '#f6e1a6', '#fff6d6', '#d2aa5e', '#fff0bd', '#c59b4e', '#fff9e8'], 35, 'angular')),
    bevel(10, 'inner', 165), innerGlow('#fff9e4', 9, 0.6), satin('#fff2cf', 0.25),
    stroke(2, '#7a5a22'), texture('grain', 0.1),
  ], none(), ['champagne', 'hologram', 'gold', 'pearl', 'wedding', 'invitation', 'logo', 'animated'], [
    { id: 'champagne-sparkle', kind: 'sparkle', enabled: true, duration: 2.4, params: { amount: 16 }, seed: 118 },
  ]),
  definePreset('velvet-rope', 'Velvet Rope', 'metallic', ['#330815', '#a51d3e', '#e8b35a', '#ffd9a0'], [
    // Burgundy satin with a warm gilded bevel and keyline; the bevel carries its own gold highlight
    // so the lighting stays on the fabric rather than washing the whole face with the document light.
    shadow('#120309', 10, 16, 0.55),
    fill(gradient(['#8a1c38', '#b22447', '#5e0f24', '#2f0712'], 168)),
    satin('#ffd9a0', 0.32),
    Object.assign(bevel(9, 'inner', 175), {
      highlight: { color: hexColor('#ffe4a8'), blendMode: 'screen', opacity: 0.65 },
      shadow: { color: hexColor('#22050c'), blendMode: 'multiply', opacity: 0.55 },
    }),
    innerShadow('#1d040b', 4, 8, 0.55), texture('grain', 0.14),
    stroke(2.5, '#d9aa55'),
  ], none(), ['velvet', 'burgundy', 'gold', 'luxury', 'wedding', 'invitation', 'logo']),
  definePreset('dial-up-portal', 'Dial-Up Portal', 'synthwave', ['#06151f', '#24d6ff', '#ff3fd0', '#d7fbff'], [
    // Horizon-band cyan chrome between magenta and cyan blooms, with the scanline post rolling
    // slowly across the face like a CRT receiving a connection.
    glow('#ff3fd0', 28, 0.5), glow('#24d6ff', 16, 0.75),
    fill(bandedGradient([
      [0, '#07202e'], [0.2, '#0b6a8a'], [0.47, '#c9f7ff'], [0.52, '#0d3950'],
      [0.78, '#2ba7c4'], [1, '#d7fbff'],
    ], 168)),
    bevel(7, 'inner', 135), stroke(2, '#06151f'),
    post('scanlines', { amount: 0.18, period: 4 }, 0.45),
  ], warp('textWave4', 0.38, 0.58), ['modem', 'dial-up', 'cyber', 'portal', 'neon', 'retro', 'animated'], [
    { id: 'portal-roll', kind: 'scanlineRoll', enabled: true, duration: 4, params: {}, seed: 31 },
  ]),
  definePreset('maximum-presentation', 'Maximum Presentation', 'nineties', ['#fff1bd', '#f59c37', '#9b3037', '#481f33'], [
    // Everything the school computer club wanted at once: Office fire ramp, tapered Stop warp,
    // deep extrusion and a hard offset underlay, kept readable by the dark keyline.
    shadow('#1a0a06', 14, 0, 1),
    extrude(54, '#481f33', 90),
    fill(ramp('fire')), bevel(8, 'inner', 140), innerGlow('#ffe6a0', 8, 0.35),
    stroke(3, '#2b0a02'),
  ], warp('textStop', 0.42, 0.55), ['office', 'wordart', 'maximal', 'fire', 'presentation', 'logo', 'title']),
  definePreset('cd-rom-deluxe', 'CD-ROM Deluxe', 'y2k', ['#eafcff', '#c6a4ff', '#ff9ad8', '#9affdf'], [
    // The iridescent disc face: a conic rainbow that slowly turns through hue, split at the rim
    // with prism dispersion and held by a navy keyline.
    shadow('#0a0a1c', 10, 10, 0.5),
    fill(gradient(['#eafcff', '#c6a4ff', '#ff9ad8', '#9affdf', '#8fc7ff', '#eafcff'], 30, 'angular')),
    bevel(12, 'inner', 190), innerGlow('#ffffff', 8, 0.6),
    stroke(2, '#27305e'), dispersion(4, 0.65),
  ], none(), ['cd', 'cd-rom', 'hologram', 'iridescent', 'y2k', 'chrome', 'animated'], [
    { id: 'cd-hue', kind: 'hueCycle', enabled: true, duration: 5, params: {}, seed: 64 },
  ]),
  definePreset('mall-fountain', 'Mall Fountain', 'y2k', ['#e4f5f0', '#7aafb9', '#3c607e', '#ffffff'], [
    // Calm-water ramp with a gentle specular sweep, a soft inner glint and a reflection of the
    // polished surround; the dark blue edge keeps the pale water readable on light pages.
    shadow('#123244', 10, 12, 0.4),
    fill(ramp('calm-water')), bevel(8, 'inner', 150), innerGlow('#ffffff', 10, 0.5),
    stroke(2, '#2c5a74'), reflection(0.4, 0.28),
  ], none(), ['fountain', 'water', 'mall', 'calm', 'reflection', 'animated'], [
    { id: 'fountain-sweep', kind: 'specularSweep', enabled: true, duration: 8, params: {}, seed: 12 },
  ]),
  definePreset('printer-jam', 'Printer Jam', 'texture', ['#f4f1e8', '#1a1a1a', '#ff3f7f', '#00b7c7'], [
    // Ink on cream stock with a cyan plate out of register and horizontal glitch tears; the dark
    // outline keeps the paper edge visible on transparency.
    shadow('#111111', 7, 0, 1), inkPlate('#00b7c7', 5, 350, 0.75),
    fill(solid('#f4f1e8')), stroke(2, '#111111'),
    post('aberration', { amount: 2 }, 0.55), post('glitch', { amount: 0.22 }, 0.55),
    post('grain', { amount: 0.18 }, 0.4),
  ], none(), ['printer', 'misprint', 'glitch', 'zine', 'mono', 'retro']),
];

/**
 * Restyle an element with a preset.
 *
 * A style is mostly an effect stack, and an effect stack is the one thing every drawable element
 * has, so a stamp can wear any of these. What a stamp cannot wear is the warp or the font: it has
 * geometry rather than an envelope and no glyphs to set. Those parts are skipped rather than
 * refused, so applying `Memphis Confetti` to a zigzag gives its colours, keyline and halftone
 * without the wave the same preset would put through a word.
 */
export function applyPresetToElement(
  element: TextElement | ShapeElement,
  preset: Preset,
  replaceFont = false,
): void {
  element.effects = structuredClone(preset.apply.effects).map((effect) => ({ ...effect, id: createId() }));
  element.animations = structuredClone(preset.apply.animations ?? []).map((track) => ({ ...track, id: createId() }));
  if (element.type !== 'text') return;
  element.warp = structuredClone(preset.apply.warp);
  if (replaceFont && preset.apply.font) element.font = { ...element.font, ...preset.apply.font };
}

export function getPreset(id: string): Preset | undefined {
  return BUILT_IN_PRESETS.find((preset) => preset.id === id);
}

function hexColor(hex: string, alpha = 1): Rgba {
  const value = Number.parseInt(hex.slice(1), 16);
  return [((value >> 16) & 255) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255, alpha];
}
