import { deflateSync, strToU8 } from 'fflate';
import { describe, expect, it } from 'vitest';

import { createDefaultDocument } from '../model/defaults';
import { DOC_VERSION } from '../model/types';
import { buildShareUrl, decodeShareFragment, encodeShareFragment } from './url';

const fixture = () => createDefaultDocument({
  documentId: 'share-document',
  elementId: 'share-element',
  fillId: 'share-fill',
  now: '2026-01-02T03:04:05.000Z',
});

describe('share URLs', () => {
  it('round-trips a document and forks its identity', () => {
    const source = fixture();
    const fragment = encodeShareFragment(source);
    const decoded = decodeShareFragment(fragment);

    expect(decoded).not.toBeNull();
    expect(decoded!.id).not.toBe(source.id);
    expect(decoded!.elements).toEqual(source.elements);
  });

  it('builds a path-preserving URL and rejects embedded assets', () => {
    const source = fixture();
    expect(buildShareUrl(source, { origin: 'https://wordwarp.test', pathname: '/studio' })).toContain('/studio#ww=1.');
    source.assets.font = { id: 'font', kind: 'font', name: 'Font', mime: 'font/ttf', sha256: 'abc' };
    expect(() => encodeShareFragment(source)).toThrow('embedded assets');
  });

  it('rejects oversized source documents and fragments before inflation', () => {
    const source = fixture();
    const element = source.elements[0]!;
    if (element.type !== 'text') throw new Error('Expected a text fixture');
    element.text = 'x'.repeat(1_000_000);
    expect(() => encodeShareFragment(source)).toThrow('too large');
    expect(() => decodeShareFragment(`ww=1.${'a'.repeat(8000)}`)).toThrow('URL exceeds');
  });

  it('explains a cut-off or damaged share link', () => {
    expect(() => decodeShareFragment('ww=1.')).toThrow('incomplete or damaged');
    expect(() => decodeShareFragment('ww=1.%%%')).toThrow('incomplete or damaged');
  });

  it('rejects a share link from a newer version', () => {
    expect(() => decodeShareFragment('ww=2.AAAA')).toThrow('newer version');
    const future = { ...fixture(), version: 99 };
    expect(() => decodeShareFragment(fragmentOf(JSON.stringify(future)))).toThrow('newer version');
  });

  it('rejects compressed content that is not a WordWarp project', () => {
    expect(() => decodeShareFragment(fragmentOf('not json'))).toThrow('valid WordWarp project');
    expect(() => decodeShareFragment(fragmentOf('{}'))).toThrow('valid WordWarp project');
  });

  it('stops a small compressed share bomb at the import limit', () => {
    const huge = fixture();
    huge.elements[0] = { ...huge.elements[0]!, text: 'x'.repeat(1_200_000) } as typeof huge.elements[number];
    const fragment = fragmentOf(JSON.stringify(huge));
    expect(fragment.length).toBeLessThan(8000);
    expect(() => decodeShareFragment(fragment)).toThrow('import limit');
  });

  it('opens an older share link through its migrations', () => {
    const source = fixture();
    const legacy = structuredClone(source) as unknown as Record<string, unknown>;
    legacy.version = 1;
    const decoded = decodeShareFragment(fragmentOf(JSON.stringify(legacy)));
    expect(decoded?.version).toBe(DOC_VERSION);
    expect(decoded?.elements).toEqual(source.elements);
  });
});

function fragmentOf(json: string): string {
  const compressed = deflateSync(strToU8(json), { level: 9 });
  return `ww=1.${Buffer.from(compressed).toString('base64url')}`;
}
