import { afterEach, describe, expect, it, vi } from 'vitest';

import { focusFirstInvalidField } from '@/utils/focusFirstInvalidField';

describe('focusFirstInvalidField', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('focuses the first field in error, not one outside the container', async () => {
    document.body.innerHTML = `
      <input aria-invalid="true" />
      <div class="form"><input id="valid" /><div data-invalid="true"><input id="first" /></div><input aria-invalid="true" /></div>`;

    focusFirstInvalidField('.form');

    await vi.waitFor(() => expect(document.activeElement?.id).toBe('first'));
  });

  it('focuses the field after a result banner has scrolled itself into view', async () => {
    document.body.innerHTML = '<div class="form"><input id="field" aria-invalid="true" /></div>';
    const order: string[] = [];
    document.querySelector('#field')?.addEventListener('focus', () => order.push('field focus'));

    focusFirstInvalidField('.form');
    // The banner renders after the call and scrolls in the next frame.
    requestAnimationFrame(() => order.push('banner scroll'));

    await vi.waitFor(() => expect(order).toEqual(['banner scroll', 'field focus']));
  });

  it('closes the calendar that focus opens on a date field', async () => {
    document.body.innerHTML = '<div class="form"><input id="date" aria-invalid="true" /></div>';
    const close = vi.fn();
    Object.assign(document.querySelector('#date')!, { _flatpickr: { close } });

    focusFirstInvalidField('.form');

    await vi.waitFor(() => expect(close).toHaveBeenCalledOnce());
  });
});
