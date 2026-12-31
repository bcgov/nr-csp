// Carbon marks some inputs invalid, and only the wrapper of its combo boxes and dropdowns.
const INVALID_FIELDS = '[aria-invalid="true"], [data-invalid] input, [data-invalid] [role="combobox"]';

type DateField = HTMLElement & { _flatpickr?: { close: () => void } };

/** Moves focus to the first field in error inside the container, once the errors have rendered. */
export const focusFirstInvalidField = (containerSelector: string) => {
  // After the next frame, in which a result banner scrolls itself into view: the field must end up on screen.
  requestAnimationFrame(() =>
    window.setTimeout(() => {
      const field = document.querySelector(containerSelector)?.querySelector<DateField>(INVALID_FIELDS);
      field?.focus();
      // Focus opens a date field's calendar, which would cover its error.
      field?._flatpickr?.close();
    }),
  );
};
