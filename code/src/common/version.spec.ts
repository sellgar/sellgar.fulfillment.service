import { checkedVersion } from './version';

describe('Integration versions', () => {
  it('preserves bigint precision', () => {
    expect(checkedVersion('9007199254740993')).toBe('9007199254740993');
  });

  it.each([0, -1, NaN, Infinity, 1.5, Number.MAX_SAFE_INTEGER + 1, '', '01', '-1', null, undefined])(
    'rejects an invalid version %p',
    (input) => {
      expect(() => checkedVersion(input)).toThrow();
    },
  );

  it('rejects values outside PostgreSQL bigint', () => {
    expect(() => checkedVersion('9223372036854775808')).toThrow();
  });
});
