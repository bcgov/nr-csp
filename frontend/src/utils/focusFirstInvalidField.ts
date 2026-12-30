// Carbon marks some inputs invalid, and only the wrapper of its combo boxes and dropdowns.
const INVALID_FIELDS = '[aria-invalid="true"], [data-invalid] input, [data-invalid] [role="combobox"]';

/** Moves focus to the first field in error inside the container, once the errors have rendered. */
export const focusFirstInvalidField = (containerSelector: string) => {
  window.setTimeout(() => {
    document.querySelector(containerSelector)?.querySelector<HTMLElement>(INVALID_FIELDS)?.focus();
  });
};
