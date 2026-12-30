import type { AnimationTrack, Effect, FontSpec, TextElement, WarpSpec } from '../model/types';

export type PresetCategory =
  | 'metallic'
  | 'synthwave'
  | 'y2k'
  | 'nineties'
  | 'dimensional'
  | 'texture'
  | 'sweets'
  | 'spooky'
  | 'cosmic'
  | 'user';

/**
 * A filter chip in the style rack: a preset category, the unfiltered shelf, or the visitor's own
 * favourites. The favourites chip is a view over the same built-in presets rather than a category
 * any preset carries, which is why it is not part of `PresetCategory`.
 */
export type PresetFilter = PresetCategory | 'all' | 'favourites';

/**
 * Category tabs, in picker order, with the short labels the chip row shows.
 *
 * Lives beside `PresetCategory` rather than in the view so that adding a category and forgetting
 * to surface it is a test failure instead of a set of presets no one can reach: widening the union
 * without adding a tab here leaves those presets filtered out of every tab but "All".
 *
 * `user` is deliberately absent. Nothing constructs a preset with that category yet, and the picker
 * iterates `BUILT_IN_PRESETS`, so a chip for it would filter to an empty list. Whatever surfaces
 * saved presets later decides whether it belongs in this row or its own section.
 */
export const PRESET_CATEGORY_TABS: ReadonlyArray<{ id: PresetFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'favourites', label: 'Favourites' },
  { id: 'metallic', label: 'Metal' },
  { id: 'synthwave', label: 'Synth' },
  { id: 'y2k', label: 'Y2K' },
  { id: 'nineties', label: '90s' },
  { id: 'dimensional', label: '3D' },
  { id: 'texture', label: 'FX' },
  { id: 'sweets', label: 'Sweets' },
  { id: 'spooky', label: 'Spooky' },
  { id: 'cosmic', label: 'Cosmic' },
];

export interface Preset {
  id: string;
  name: string;
  category: PresetCategory;
  tags: string[];
  preview: string[];
  animated: boolean;
  apply: {
    effects: Effect[];
    warp: WarpSpec;
    font?: Partial<FontSpec>;
    animations?: AnimationTrack[];
  };
}

export type PresetTarget = Pick<TextElement, 'effects' | 'warp' | 'font' | 'animations'>;
