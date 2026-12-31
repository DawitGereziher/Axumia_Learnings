import { inRankOrder, parseSearch } from './course-search';

describe('parseSearch', () => {
  it('builds a prefix query from the words of any script', () => {
    expect(parseSearch('  Python  basics ')).toEqual({
      text: 'Python  basics',
      prefixQuery: 'python:* & basics:*',
    });
    expect(parseSearch('የአማርኛ ሰዋሰው')?.prefixQuery).toBe('የአማርኛ:* & ሰዋሰው:*');
  });

  it('drops query syntax so nothing can be injected into to_tsquery', () => {
    expect(parseSearch("a' | b:* & !(c)")?.prefixQuery).toBe('a:* & b:* & c:*');
    expect(parseSearch('"&|!:*')).toBeNull();
    expect(parseSearch('')).toBeNull();
    expect(parseSearch(undefined)).toBeNull();
  });

  it('limits the length and the number of words', () => {
    const many = Array.from({ length: 20 }, (_, i) => `w${i}`).join(' ');
    expect(parseSearch(many)?.prefixQuery.split(' & ')).toHaveLength(8);
    expect(parseSearch('x'.repeat(500))?.text).toHaveLength(100);
  });
});

describe('inRankOrder', () => {
  it('orders rows by rank and puts unranked rows last', () => {
    const rows = [{ id: 'c' }, { id: 'x' }, { id: 'a' }, { id: 'b' }];
    expect(inRankOrder(rows, ['a', 'b', 'c']).map((r) => r.id)).toEqual([
      'a',
      'b',
      'c',
      'x',
    ]);
  });
});
