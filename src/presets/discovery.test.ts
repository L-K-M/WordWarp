import { describe, expect, it } from 'vitest';

import {
  filterPresetLibrary, parseFavouriteIds, pickSurprisePreset, SEARCH_ALIASES,
  SURPRISE_PRESET_IDS, toggleFavouriteId,
} from './discovery';
import { BUILT_IN_PRESETS } from './library';
import { PRESET_CATEGORY_TABS } from './types';

const knownIds = new Set(BUILT_IN_PRESETS.map((preset) => preset.id));

describe('style rack discovery', () => {
  it('keeps only known, unique preset ids from stored favourites', () => {
    expect(parseFavouriteIds('["gold-bar","gold-bar","missing",7]', knownIds)).toEqual(['gold-bar']);
    expect(parseFavouriteIds('not json', knownIds)).toEqual([]);
    expect(parseFavouriteIds('{"gold-bar":true}', knownIds)).toEqual([]);
    expect(parseFavouriteIds(null, knownIds)).toEqual([]);
  });

  it('toggles a favourite without mutating the list', () => {
    const before = ['gold-bar'];
    expect(toggleFavouriteId(before, 'nebula')).toEqual(['gold-bar', 'nebula']);
    expect(toggleFavouriteId(before, 'gold-bar')).toEqual([]);
    expect(before).toEqual(['gold-bar']);
  });

  it('filters by category, favourites and multi-word search including category labels', () => {
    expect(filterPresetLibrary(BUILT_IN_PRESETS, 'all', '').length).toBe(BUILT_IN_PRESETS.length);
    expect(filterPresetLibrary(BUILT_IN_PRESETS, 'spooky', '').length).toBeGreaterThan(0);
    expect(filterPresetLibrary(BUILT_IN_PRESETS, 'favourites', '', new Set(['gold-bar', 'nebula']))
      .map((preset) => preset.id)).toEqual(['gold-bar', 'nebula']);
    expect(filterPresetLibrary(BUILT_IN_PRESETS, 'all', 'gold bar').map((preset) => preset.id))
      .toEqual(['gold-bar']);
    const nineties = BUILT_IN_PRESETS.filter((preset) => preset.category === 'nineties');
    expect(filterPresetLibrary(BUILT_IN_PRESETS, 'all', '90s').length).toBe(nineties.length);
    const threeDimensional = BUILT_IN_PRESETS.filter((preset) => preset.category === 'dimensional');
    expect(filterPresetLibrary(BUILT_IN_PRESETS, 'all', '3D').length).toBe(threeDimensional.length);
    expect(filterPresetLibrary(BUILT_IN_PRESETS, 'all', 'rainbow 90s').length).toBeGreaterThan(0);
    expect(filterPresetLibrary(BUILT_IN_PRESETS, 'all', 'gold logo').some((preset) => preset.id === 'gold-bar')).toBe(true);
  });

  it('treats prototype property names as ordinary search words', () => {
    expect(filterPresetLibrary(BUILT_IN_PRESETS, 'all', 'constructor')).toEqual([]);
    expect(filterPresetLibrary(BUILT_IN_PRESETS, 'all', '__proto__')).toEqual([]);
    expect(filterPresetLibrary(BUILT_IN_PRESETS, 'all', 'toString')).toEqual([]);
  });

  it('finds sensible looks for occasion words that are not preset names', () => {
    for (const id of [...SEARCH_ALIASES.values()].flat()) expect(knownIds.has(id), id).toBe(true);
    expect(filterPresetLibrary(BUILT_IN_PRESETS, 'all', 'halloween').length).toBeGreaterThanOrEqual(8);
    expect(filterPresetLibrary(BUILT_IN_PRESETS, 'all', 'wedding').some((preset) => preset.id === 'rose-gold')).toBe(true);
    expect(filterPresetLibrary(BUILT_IN_PRESETS, 'all', 'birthday').some((preset) => preset.id === 'bubble-inflate')).toBe(true);
    expect(filterPresetLibrary(BUILT_IN_PRESETS, 'all', 'logo').some((preset) => preset.id === 'gold-bar')).toBe(true);
    expect(filterPresetLibrary(BUILT_IN_PRESETS, 'all', 'zzzzz')).toEqual([]);
  });

  it('surprises with curated existing styles and avoids repeating the current one', () => {
    expect(SURPRISE_PRESET_IDS.length).toBeGreaterThan(20);
    for (const id of SURPRISE_PRESET_IDS) expect(knownIds.has(id), id).toBe(true);
    const first = pickSurprisePreset(BUILT_IN_PRESETS, null, () => 0);
    expect(first?.id).toBe(SURPRISE_PRESET_IDS[0]);
    const next = pickSurprisePreset(BUILT_IN_PRESETS, first!.id, () => 0);
    expect(next?.id).not.toBe(first?.id);
    expect(pickSurprisePreset(BUILT_IN_PRESETS, null, () => 1)).toBeDefined();
  });

  it('offers a Favourites chip without losing the All chip first', () => {
    expect(PRESET_CATEGORY_TABS[0]?.id).toBe('all');
    expect(PRESET_CATEGORY_TABS.some((tab) => tab.id === 'favourites')).toBe(true);
  });
});
