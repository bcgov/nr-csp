import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { useStableCallback } from './useStableCallback';

describe('useStableCallback', () => {
  it('keeps one identity and runs the latest callback', () => {
    const { result, rerender } = renderHook(({ value }) => useStableCallback(() => value), {
      initialProps: { value: 'first' },
    });
    const firstIdentity = result.current;
    rerender({ value: 'second' });
    expect(result.current).toBe(firstIdentity);
    expect(result.current()).toBe('second');
  });
});
