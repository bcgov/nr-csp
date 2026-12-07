import { renderHook, act, waitFor } from '@testing-library/react';
import { describe, it, expect, beforeEach, vi } from 'vitest';

import { useSearchTableState } from './useSearchTableState';

type Filters = { invoiceNum?: string; status?: string };

const NS = 'csp.table.test.v1';

beforeEach(() => {
  window.sessionStorage.clear();
});

describe('useSearchTableState.applySearch', () => {
  it('applies the first search on page 1 without a rerun', () => {
    const rerun = vi.fn().mockResolvedValue(undefined);
    const { result } = renderHook(() => useSearchTableState<Filters>(NS, 100));

    act(() => result.current.applySearch({ invoiceNum: 'DEMO-*' }, rerun));

    expect(result.current.hasSearched).toBe(true);
    expect(result.current.appliedFilters).toEqual({ invoiceNum: 'DEMO-*' });
    expect(result.current.page).toBe(1);
    expect(rerun).not.toHaveBeenCalled();
  });

  it('reruns the search when the same criteria are searched again on page 1', () => {
    const rerun = vi.fn().mockResolvedValue(undefined);
    const { result } = renderHook(() => useSearchTableState<Filters>(NS, 100));
    act(() => result.current.applySearch({ invoiceNum: 'DEMO-*' }, rerun));

    act(() => result.current.applySearch({ invoiceNum: 'DEMO-*' }, rerun));

    expect(rerun).toHaveBeenCalledTimes(1);
    expect(result.current.appliedFilters).toEqual({ invoiceNum: 'DEMO-*' });
  });

  it('treats an unset criterion as equal to one missing from the saved search', () => {
    // A search restored from sessionStorage has lost its undefined fields.
    window.sessionStorage.setItem(`${NS}.hasSearched`, 'true');
    window.sessionStorage.setItem(`${NS}.appliedFilters`, JSON.stringify({ invoiceNum: 'DEMO-*' }));
    const rerun = vi.fn().mockResolvedValue(undefined);
    const { result } = renderHook(() => useSearchTableState<Filters>(NS, 100));

    act(() => result.current.applySearch({ invoiceNum: 'DEMO-*', status: undefined }, rerun));

    expect(rerun).toHaveBeenCalledTimes(1);
  });

  it('applies changed criteria and returns to page 1 without a rerun', () => {
    const rerun = vi.fn().mockResolvedValue(undefined);
    const { result } = renderHook(() => useSearchTableState<Filters>(NS, 100));
    act(() => result.current.applySearch({ invoiceNum: 'DEMO-*' }, rerun));
    act(() => result.current.setPage(3));

    act(() => result.current.applySearch({ invoiceNum: 'DEMO-*', status: 'INB' }, rerun));

    expect(result.current.appliedFilters).toEqual({ invoiceNum: 'DEMO-*', status: 'INB' });
    expect(result.current.page).toBe(1);
    expect(rerun).not.toHaveBeenCalled();
  });

  it('returns to page 1 without a rerun when the same criteria are searched from a later page', () => {
    const rerun = vi.fn().mockResolvedValue(undefined);
    const { result } = renderHook(() => useSearchTableState<Filters>(NS, 100));
    act(() => result.current.applySearch({ invoiceNum: 'DEMO-*' }, rerun));
    act(() => result.current.setPage(2));

    act(() => result.current.applySearch({ invoiceNum: 'DEMO-*' }, rerun));

    expect(result.current.page).toBe(1);
    expect(rerun).not.toHaveBeenCalled();
  });

  it('reports a rerun as in flight until it settles', async () => {
    let finish: () => void = () => {};
    const rerun = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
    const { result } = renderHook(() => useSearchTableState<Filters>(NS, 100));
    act(() => result.current.applySearch({ invoiceNum: 'DEMO-*' }, rerun));
    expect(result.current.isRerunning).toBe(false);

    act(() => result.current.applySearch({ invoiceNum: 'DEMO-*' }, rerun));
    expect(result.current.isRerunning).toBe(true);

    act(() => finish());
    await waitFor(() => expect(result.current.isRerunning).toBe(false));
  });

  // A rerun that stays pending until the test settles it.
  const pendingRerun = () => {
    let settle: () => void = () => {};
    const rerun = vi.fn(() => new Promise<void>((resolve) => (settle = resolve)));
    return { rerun, settle: () => settle() };
  };

  it('ends the rerun indicator when the page changes to another search', () => {
    const { rerun } = pendingRerun();
    const { result } = renderHook(() => useSearchTableState<Filters>(NS, 100));
    act(() => result.current.applySearch({ invoiceNum: 'DEMO-*' }, rerun));
    act(() => result.current.applySearch({ invoiceNum: 'DEMO-*' }, rerun));

    act(() => result.current.setPage(2));

    expect(result.current.isRerunning).toBe(false);
  });

  it('ends the rerun indicator when the filters are cleared', async () => {
    const { rerun, settle } = pendingRerun();
    const { result } = renderHook(() => useSearchTableState<Filters>(NS, 100));
    act(() => result.current.applySearch({ invoiceNum: 'DEMO-*' }, rerun));
    act(() => result.current.applySearch({ invoiceNum: 'DEMO-*' }, rerun));

    act(() => result.current.reset());
    act(() => result.current.applySearch({ invoiceNum: 'DEMO-*' }, rerun));
    await act(async () => settle());

    expect(result.current.isRerunning).toBe(false);
  });

  it('keeps a later rerun on screen when an earlier one settles', async () => {
    const first = pendingRerun();
    const second = pendingRerun();
    const { result } = renderHook(() => useSearchTableState<Filters>(NS, 100));
    act(() => result.current.applySearch({ invoiceNum: 'DEMO-*' }, first.rerun));
    act(() => result.current.applySearch({ invoiceNum: 'DEMO-*' }, first.rerun));
    act(() => result.current.applySearch({ invoiceNum: 'DEMO-R2-*' }, second.rerun));
    act(() => result.current.applySearch({ invoiceNum: 'DEMO-R2-*' }, second.rerun));

    await act(async () => first.settle());
    expect(result.current.isRerunning).toBe(true);

    await act(async () => second.settle());
    expect(result.current.isRerunning).toBe(false);
  });
});
