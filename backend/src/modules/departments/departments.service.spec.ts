import { wouldCreateCycle } from './departments.service';

describe('wouldCreateCycle', () => {
  const parentOf = new Map<string, string | null>([
    ['root', null],
    ['a', 'root'],
    ['b', 'a'],
    ['c', 'b'],
  ]);

  it('allows moving under an unrelated branch or to the top level', () => {
    expect(wouldCreateCycle('c', 'root', parentOf)).toBe(false);
    expect(wouldCreateCycle('c', null, parentOf)).toBe(false);
  });
  it('rejects moving a department under itself', () => {
    expect(wouldCreateCycle('a', 'a', parentOf)).toBe(true);
  });
  it('rejects moving a department under its own descendant', () => {
    expect(wouldCreateCycle('a', 'c', parentOf)).toBe(true);
    expect(wouldCreateCycle('root', 'b', parentOf)).toBe(true);
  });
  it('refuses to extend a pre-existing loop', () => {
    const bad = new Map<string, string | null>([['x', 'y'], ['y', 'x']]);
    expect(wouldCreateCycle('z', 'x', bad)).toBe(true);
  });
});
