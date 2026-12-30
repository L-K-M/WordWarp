import { PRESET_CATEGORY_TABS, type Preset, type PresetFilter } from './types';

/** Layout preference only: favourites belong to this browser, not to any document. */
export const FAVOURITES_STORAGE_KEY = 'wordwarp:favourite-presets';

/**
 * Styles that reliably look good at card size on both dark and transparent grounds, sampled
 * across every category. Keeping the pool curated is what makes "Surprise me" safe to press:
 * every candidate is a finished look rather than an arbitrary entry from the catalogue.
 */
export const SURPRISE_PRESET_IDS: readonly string[] = [
  'chrome-classic', 'liquid-chrome', 'gold-bar', 'brass-plaque', 'cold-steel', 'rose-gold',
  'holographic-foil', 'meltorama', 'meltorama-ii', 'showroom-chrome', 'trophy-gold',
  'airbrush-chrome', 'molten-gold', 'sterling-mirror', 'chrome-dome',
  'outrun-sunset', 'chrome-sunset', 'miami-vice', 'chrome-magenta', 'vaporwave-mall',
  'arcade-cabinet', 'aurora-borealis',
  'aqua-gel', 'gel-gloss', 'bubble-inflate', 'glitter-text',
  'wordart-classic', 'memphis-party', 'nickelodeon-splat', 'extreme-sports', 'lisa-frank',
  'graffiti-wildstyle',
  'deep-extrude', 'isometric-block', 'long-shadow-flat', 'inflated-balloon', 'stained-glass',
  'topographic-taffy',
  'candy-cane', 'cotton-candy', 'gumdrop', 'bubblegum-blow', 'chocolate-bar',
  'pumpkin-carve', 'toxic-slime', 'red-giant', 'solar-flare',
  'comic-pow', 'jazz-cup', 'memphis-confetti', 'squiggle-scribble', 'acid-smiley',
  'bubble-tag', 'hi-top-fresh', 'mixtape-label', 'floppy-disk', 'pizza-party', 'zigzag-bolt',
  'grid-lock', 'airbrush-tee', 'trapper-keeper', 'puffy-sticker',
  'riso-duotone', 'satin-stitch-sampler', 'cross-polar-crystal', 'thermal-camera',
  'molten-core', 'night-vision', 'terminal',
];

/**
 * Occasion and mood words people type when they do not know a style's name. Keeping these as
 * search aliases rather than renaming or re-tagging presets leaves every existing preset id and
 * tag list untouched while letting "wedding", "halloween" or "logo" find sensible starting points.
 */
export const SEARCH_ALIASES: ReadonlyMap<string, readonly string[]> = new Map([
  ['halloween', ['blood-drip', 'ghost', 'gravestone', 'toxic-slime', 'pumpkin-carve', 'vampire', 'witchcraft', 'zombie']],
  ['wedding', ['rose-gold', 'gold-bar', 'trophy-gold', 'airbrush-chrome', 'letterpress', 'stained-glass', 'satin-stitch-sampler', 'chrome-classic']],
  ['invitation', ['rose-gold', 'gold-bar', 'trophy-gold', 'airbrush-chrome', 'letterpress', 'stained-glass', 'satin-stitch-sampler', 'chrome-classic', 'frosted-glass']],
  ['birthday', ['memphis-party', 'nickelodeon-splat', 'bubble-inflate', 'inflated-balloon', 'glitter-text', 'lisa-frank', 'bubblegum-blow', 'cotton-candy', 'acid-smiley', 'bubble-tag', 'puffy-sticker', 'candy-cane', 'gumdrop']],
  ['party', ['memphis-party', 'nickelodeon-splat', 'bubble-inflate', 'inflated-balloon', 'glitter-text', 'lisa-frank', 'bubblegum-blow', 'acid-smiley', 'bubble-tag', 'puffy-sticker', 'disco-fever', 'jazz-cup', 'memphis-confetti']],
  ['school', ['wordart-classic', 'trapper-keeper', 'grid-lock', 'lisa-frank', 'floppy-disk', 'mixtape-label', 'puffy-sticker']],
  ['christmas', ['candy-cane', 'peppermint', 'glitter-text', 'frosted-ice']],
  ['holiday', ['candy-cane', 'peppermint', 'glitter-text', 'frosted-ice', 'starfield']],
  ['logo', ['chrome-classic', 'gold-bar', 'trophy-gold', 'airbrush-chrome', 'showroom-chrome', 'deep-extrude', 'isometric-block', 'long-shadow-flat', 'brass-plaque', 'sterling-mirror']],
  ['title', ['outrun-sunset', 'vhs-title-card', 'deep-extrude', 'comic-pow', 'long-shadow-flat', 'chrome-magenta']],
  ['neon', ['neon-grid', 'laser-beam', 'arcade-cabinet', 'outrun-sunset', 'chrome-sunset', 'vhs-title-card', 'night-market', 'vaporwave-mall']],
  ['dark', ['gunmetal', 'carbon-fibre', 'vampire', 'black-hole', 'night-vision', 'terminal', 'magma-fissure']],
]);

/** Read the stored favourite ids, dropping anything that is not a known built-in preset. */
export function parseFavouriteIds(raw: string | null, knownIds: ReadonlySet<string>): string[] {
  if (!raw) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const seen = new Set<string>();
  const ids: string[] = [];
  for (const value of parsed) {
    if (typeof value !== 'string' || !knownIds.has(value) || seen.has(value)) continue;
    seen.add(value);
    ids.push(value);
  }
  return ids;
}

export function toggleFavouriteId(ids: readonly string[], id: string): string[] {
  return ids.includes(id) ? ids.filter((candidate) => candidate !== id) : [...ids, id];
}

export function readFavouriteIds(knownIds: ReadonlySet<string>): string[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    return parseFavouriteIds(localStorage.getItem(FAVOURITES_STORAGE_KEY), knownIds);
  } catch {
    // Blocked storage leaves favourites for the session only.
    return [];
  }
}

export function writeFavouriteIds(ids: readonly string[]): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(FAVOURITES_STORAGE_KEY, JSON.stringify(ids));
  } catch {
    // Full or blocked storage: keep the in-memory list for this session.
  }
}

/**
 * Filter the style shelf by chip, favourite set and search text.
 *
 * Search matches the name, the tags, the category id and the category tab label, and every word
 * in the query must match, so "90s pink" narrows rather than empties. Matching the tab label lets
 * "3D", "FX" and "90s" find their whole category the way clicking its chip would.
 */
export function filterPresetLibrary(
  presets: readonly Preset[],
  filter: PresetFilter,
  query: string,
  favouriteIds: ReadonlySet<string> = new Set(),
): Preset[] {
  const terms = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  return presets.filter((preset) => {
    if (filter === 'favourites') {
      if (!favouriteIds.has(preset.id)) return false;
    } else if (filter !== 'all' && preset.category !== filter) {
      return false;
    }
    if (terms.length === 0) return true;
    const categoryLabel = PRESET_CATEGORY_TABS.find((tab) => tab.id === preset.category)?.label ?? '';
    const haystack = `${preset.name} ${preset.tags.join(' ')} ${preset.category} ${categoryLabel}`
      .toLocaleLowerCase();
    return terms.every((term) => haystack.includes(term) || SEARCH_ALIASES.get(term)?.includes(preset.id) === true);
  });
}

/**
 * Pick a surprise style from the curated pool, never the one already showing.
 *
 * `random` is injected so tests can pin the choice; production uses `Math.random` because this
 * only chooses which preset to apply, and the applied document itself stays fully deterministic.
 */
export function pickSurprisePreset(
  presets: readonly Preset[],
  avoidId: string | null = null,
  random: () => number = Math.random,
): Preset | undefined {
  const curated = SURPRISE_PRESET_IDS.flatMap((id) => {
    const preset = presets.find((candidate) => candidate.id === id);
    return preset ? [preset] : [];
  });
  const pool = curated.length > 0 ? curated : [...presets];
  const choices = pool.filter((preset) => preset.id !== avoidId);
  const candidates = choices.length > 0 ? choices : pool;
  if (candidates.length === 0) return undefined;
  const raw = random();
  const clamped = Number.isFinite(raw) ? Math.min(1, Math.max(0, raw)) : 0;
  return candidates[Math.min(candidates.length - 1, Math.floor(clamped * candidates.length))];
}
