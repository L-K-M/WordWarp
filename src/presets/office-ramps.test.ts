import { describe, expect, it } from 'vitest';

import { officeRampColors } from './office-ramps';

describe('office ramps', () => {
  it('returns nothing for property names inherited from Object.prototype', () => {
    expect(officeRampColors('constructor')).toBeNull();
    expect(officeRampColors('__proto__')).toBeNull();
    expect(officeRampColors('toString')).toBeNull();
    expect(officeRampColors('hasOwnProperty')).toBeNull();
  });
});
