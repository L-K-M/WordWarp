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

  it('keeps the legacy bounds while inkBounds covers right overhang and negative letter spacing', () => {
    const element = textElement({
      text: 'WordWarp',
      layout: { size: 164, letterSpacing: -0.055 },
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

    // The saved-geometry box is exactly the historical advance/em box.
    expect(layout.bounds.x).toBe(0);
    expect(layout.bounds.y).toBeCloseTo(-131.2, 6);
    expect(layout.bounds.width).toBeCloseTo(842.8928, 6);
    expect(layout.bounds.height).toBeCloseTo(164, 6);

    const inkRight = layout.inkBounds.x + layout.inkBounds.width;
    expect(inkRight).toBeGreaterThanOrEqual(846.1472);
    expect(layout.inkBounds.x).toBeLessThanOrEqual(-0.0801);
  });

  it('adds left overhang from italic and swash faces to inkBounds only', () => {
    const element = textElement({ text: 'Waltz', layout: { size: 120 } });
    const layout = layoutText(contextFor(() => metrics({
      width: 100,
      actualBoundingBoxLeft: 12,
      actualBoundingBoxRight: 104,
      actualBoundingBoxAscent: 72,
      actualBoundingBoxDescent: 29,
    })), element);

    expect(layout.bounds.x).toBe(0);
    expect(layout.bounds.y).toBe(-96);
    expect(layout.bounds.width).toBe(100);
    expect(layout.bounds.height).toBe(125);
    expect(layout.inkBounds.x).toBeLessThanOrEqual(-12);
    expect(layout.inkBounds.x + layout.inkBounds.width).toBeGreaterThanOrEqual(104);
  });

  it('extends inkBounds for right-to-left and shaped ink beyond the advance box', () => {
    const element = textElement({
      text: 'مرحبا بالعالم',
      layout: { size: 110, direction: 'rtl' },
    });
    const layout = layoutText(contextFor(() => metrics({
      width: 780.1269,
      actualBoundingBoxLeft: -16.8945,
      actualBoundingBoxRight: 790.123,
      actualBoundingBoxAscent: 64.4531,
      actualBoundingBoxDescent: 29.9805,
    })), element);

    expect(layout.bounds.x).toBe(0);
    expect(layout.bounds.y).toBe(-88);
    expect(layout.bounds.width).toBeCloseTo(780.1269, 6);
    expect(layout.bounds.height).toBeCloseTo(117.9805, 6);
    const inkRight = layout.inkBounds.x + layout.inkBounds.width;
    expect(inkRight).toBeGreaterThanOrEqual(790.123);
    expect(inkRight).toBeLessThan(792);
  });

  it('keeps the legacy em-height box and extends inkBounds for descenders beyond it', () => {
    const element = textElement({
      text: 'Café\njumpy',
      layout: { size: 100, lineHeight: 1 },
    });
    const lineMetrics: Record<string, TextMetrics> = {
      Café: metrics({ width: 180, actualBoundingBoxLeft: 2, actualBoundingBoxRight: 182, actualBoundingBoxAscent: 70, actualBoundingBoxDescent: 5 }),
      jumpy: metrics({ width: 220, actualBoundingBoxLeft: 0, actualBoundingBoxRight: 220, actualBoundingBoxAscent: 50, actualBoundingBoxDescent: 40 }),
    };
    const layout = layoutText(contextFor((text) => lineMetrics[text]!), element);

    // Legacy box: ascent floor 80, the second line's 40 descent, over one line advance.
    expect(layout.bounds.x).toBe(0);
    expect(layout.bounds.y).toBe(-80);
    expect(layout.bounds.width).toBe(220);
    expect(layout.bounds.height).toBe(220);
    // Second line's 40-unit descender plus margin reaches 141, beyond the legacy 120 bottom.
    expect(layout.inkBounds.y + layout.inkBounds.height).toBeGreaterThanOrEqual(141);
  });

  it('unions centered lines in inkBounds without changing their legacy alignment box', () => {
    const element = textElement({
      text: 'AB\nC',
      layout: { size: 100, align: 'center', lineHeight: 1 },
    });
    const lineMetrics: Record<string, TextMetrics> = {
      AB: metrics({ width: 50, actualBoundingBoxLeft: 5, actualBoundingBoxRight: 58, actualBoundingBoxAscent: 60, actualBoundingBoxDescent: 5 }),
      C: metrics({ width: 20, actualBoundingBoxLeft: 0, actualBoundingBoxRight: 20, actualBoundingBoxAscent: 60, actualBoundingBoxDescent: 5 }),
    };
    const layout = layoutText(contextFor((text) => lineMetrics[text]!), element);

    expect(layout.bounds.x).toBe(-25);
    expect(layout.bounds.width).toBe(50);
    // AB is centered at -25..25 with ink -30..33; C is centered at -10..10 with ink -10..10.
    expect(layout.inkBounds.x).toBeLessThanOrEqual(-30);
    expect(layout.inkBounds.x + layout.inkBounds.width).toBeGreaterThanOrEqual(33);
  });

  it('adds negative trailing spacing back to inkBounds when the engine reports only the advance', () => {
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

    expect(layout.bounds.x).toBe(0);
    expect(layout.bounds.width).toBe(842.8928);
    expect(Number.isFinite(layout.inkBounds.x)).toBe(true);
    expect(layout.inkBounds.x + layout.inkBounds.width).toBeGreaterThanOrEqual(842.8928 + 0.055 * 164);
  });
});
