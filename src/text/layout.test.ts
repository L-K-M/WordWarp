import { afterEach, describe, expect, it, vi } from 'vitest';

import { createDefaultTextElement } from '../model/defaults';
import type { TextElement } from '../model/types';
import { applyTextTransform, layoutText, type TextContext } from './layout';

describe('text transforms', () => {
  afterEach(() => vi.restoreAllMocks());

  it('title-cases Unicode words without creating ASCII-only boundaries', () => {
    expect(applyTextTransform('café résumé niño über', 'title')).toBe('Café Résumé Niño Über');
  });

  it('supports Unicode upper and lower transforms', () => {
    expect(applyTextTransform('WordWarp', 'upper')).toBe('WORDWARP');
    expect(applyTextTransform('WordWarp', 'lower')).toBe('wordwarp');
  });

  it('does not use locale-sensitive case transforms', () => {
    vi.spyOn(String.prototype, 'toLocaleUpperCase').mockImplementation(() => {
      throw new Error('locale-sensitive uppercase was used');
    });
    vi.spyOn(String.prototype, 'toLocaleLowerCase').mockImplementation(() => {
      throw new Error('locale-sensitive lowercase was used');
    });

    expect(applyTextTransform('i I ı İ straße', 'upper')).toBe('I I I İ STRASSE');
    expect(applyTextTransform('i I ı İ', 'lower')).toBe('i i ı i\u0307');
    expect(applyTextTransform('istanbul ızmir', 'title')).toBe('Istanbul Izmir');
  });
});

describe('ink bounds', () => {
  const metrics = (overrides: Partial<TextMetrics>): TextMetrics => ({
    width: 100,
    actualBoundingBoxLeft: 0,
    actualBoundingBoxRight: 100,
    actualBoundingBoxAscent: 70,
    actualBoundingBoxDescent: 20,
    fontBoundingBoxAscent: 80,
    fontBoundingBoxDescent: 20,
    ...overrides,
  }) as TextMetrics;

  const contextFor = (measure: (text: string) => TextMetrics): TextContext => ({
    measureText: measure,
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    direction: 'ltr',
    fontKerning: 'normal',
    letterSpacing: '0px',
    wordSpacing: '0px',
  }) as unknown as TextContext;

  const textElement = (
    overrides: Omit<Partial<TextElement>, 'layout'> & { layout?: Partial<TextElement['layout']> } = {},
  ): TextElement => {
    const base = createDefaultTextElement('ink', 'fill');
    return {
      ...base,
      ...overrides,
      layout: { ...base.layout, align: 'left', ...overrides.layout },
    };
  };

  it('includes measured right overhang and negative letter spacing instead of clipping the last glyph', () => {
    const element = textElement({
      text: 'WordWarp',
      layout: {
        size: 164,
        letterSpacing: -0.055,
      },
    });
    // Chromium's measurements for the default document: advance width 842.89, real ink to
    // 846.15 because the trailing letter spacing shortens the advance but not the glyph.
    const layout = layoutText(contextFor(() => metrics({
      width: 842.8928,
      actualBoundingBoxLeft: 0.0801,
      actualBoundingBoxRight: 846.1472,
      actualBoundingBoxAscent: 117.3945,
      actualBoundingBoxDescent: 32.3516,
    })), element);

    const inkRight = layout.bounds.x + layout.bounds.width;
    expect(inkRight).toBeGreaterThanOrEqual(846.1472);
    expect(layout.bounds.x).toBeLessThanOrEqual(-0.0801);
  });

  it('includes left overhang from italic and swash faces', () => {
    const element = textElement({ text: 'Waltz', layout: { size: 120 } });
    const layout = layoutText(contextFor(() => metrics({
      width: 100,
      actualBoundingBoxLeft: 12,
      actualBoundingBoxRight: 104,
      actualBoundingBoxAscent: 72,
      actualBoundingBoxDescent: 29,
    })), element);

    expect(layout.bounds.x).toBeLessThanOrEqual(-12);
    expect(layout.bounds.x + layout.bounds.width).toBeGreaterThanOrEqual(104);
  });

  it('follows the ink of right-to-left and shaped text rather than its advance box', () => {
    const element = textElement({
      text: 'مرحبا بالعالم',
      layout: { size: 110, direction: 'rtl' },
    });
    const layout = layoutText(contextFor(() => metrics({
      width: 780.1269,
      actualBoundingBoxLeft: -16.8945,
      actualBoundingBoxRight: 776.123,
      actualBoundingBoxAscent: 64.4531,
      actualBoundingBoxDescent: 29.9805,
    })), element);

    // RTL glyphs start 16.89 units inside the line origin and stop 4 units before its advance.
    expect(layout.bounds.x).toBeGreaterThan(14);
    expect(layout.bounds.x).toBeLessThanOrEqual(16.8945);
    const inkRight = layout.bounds.x + layout.bounds.width;
    expect(inkRight).toBeGreaterThanOrEqual(776.123);
    expect(inkRight).toBeLessThan(778);
  });

  it('unions centered lines by their ink rather than by their advance boxes', () => {
    const element = textElement({
      text: 'AB\nC',
      layout: { size: 100, align: 'center', lineHeight: 1 },
    });
    const lineMetrics: Record<string, TextMetrics> = {
      AB: metrics({ width: 50, actualBoundingBoxLeft: 5, actualBoundingBoxRight: 58, actualBoundingBoxAscent: 60, actualBoundingBoxDescent: 5 }),
      C: metrics({ width: 20, actualBoundingBoxLeft: 0, actualBoundingBoxRight: 20, actualBoundingBoxAscent: 60, actualBoundingBoxDescent: 5 }),
    };
    const layout = layoutText(contextFor((text) => lineMetrics[text]!), element);

    // AB is centered at -25..25 with ink -30..33; C is centered at -10..10 with ink -10..10.
    expect(layout.bounds.x).toBeLessThanOrEqual(-30);
    expect(layout.bounds.x + layout.bounds.width).toBeGreaterThanOrEqual(33);
  });

  it('fits every line of accented text vertically instead of forcing an 80/20 em floor', () => {
    const element = textElement({
      text: 'Café\njumpy',
      layout: { size: 100, lineHeight: 1 },
    });
    const lineMetrics: Record<string, TextMetrics> = {
      Café: metrics({ width: 180, actualBoundingBoxLeft: 2, actualBoundingBoxRight: 182, actualBoundingBoxAscent: 70, actualBoundingBoxDescent: 5 }),
      jumpy: metrics({ width: 220, actualBoundingBoxLeft: 0, actualBoundingBoxRight: 220, actualBoundingBoxAscent: 50, actualBoundingBoxDescent: 25 }),
    };
    const layout = layoutText(contextFor((text) => lineMetrics[text]!), element);

    // Line one's accent tops the box at -70; line two's descender bottoms it at 100 + 25.
    expect(layout.bounds.y).toBeGreaterThan(-75);
    expect(layout.bounds.y).toBeLessThanOrEqual(-70);
    expect(layout.bounds.y + layout.bounds.height).toBeGreaterThanOrEqual(125);
    expect(layout.bounds.y + layout.bounds.height).toBeLessThanOrEqual(128);
  });

  it('falls back to the advance box when the engine does not report overhang metrics', () => {
    const element = textElement({
      text: 'WordWarp',
      layout: { size: 164, letterSpacing: -0.055 },
    });
    // WebKit reports left 0 / right width, so the negative trailing spacing must be added back
    // to keep the last glyph inside the box.
    const layout = layoutText(contextFor(() => metrics({
      width: 842.8928,
      actualBoundingBoxLeft: 0,
      actualBoundingBoxRight: 842.8928,
      actualBoundingBoxAscent: 117.3945,
      actualBoundingBoxDescent: 32.3516,
    })), element);

    expect(Number.isFinite(layout.bounds.x)).toBe(true);
    expect(layout.bounds.x + layout.bounds.width).toBeGreaterThanOrEqual(842.8928 + 0.055 * 164);
  });
});
