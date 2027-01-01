import { useState, useEffect } from 'react';

import {
  useCreateSortCodeMutation,
  useUpdateSortCodeMutation,
  extractApiErrorMessage,
  type SortCodeResponse,
} from '@/services/sortcode.service';
import { focusFirstInvalidField } from '@/utils/focusFirstInvalidField';
import { isIsoDate } from '@/utils/format';
import { staleRecordFrom } from '@/utils/staleRecord';

import type React from 'react';

interface FormValues {
  sortCode: string;
  description: string;
  effectiveDate: string;
  expiryDate: string;
}

interface FormErrors {
  sortCode?: string;
  description?: string;
  effectiveDate?: string;
  expiryDate?: string;
}

const empty: FormValues = { sortCode: '', description: '', effectiveDate: '', expiryDate: '' };

function validate(values: FormValues, mode: 'add' | 'edit'): FormErrors {
  const errors: FormErrors = {};
  if (mode === 'add') {
    if (!values.sortCode.trim()) errors.sortCode = 'Sort code is required';
    else if (values.sortCode.trim().length > 1) errors.sortCode = 'Sort code must be at most 1 character';
  }
  if (!values.description.trim()) errors.description = 'Description is required';
  if (!values.effectiveDate) errors.effectiveDate = 'Effective date is required';
  else if (!isIsoDate(values.effectiveDate)) errors.effectiveDate = 'Effective date must be a valid date (YYYY-MM-DD)';
  if (!values.expiryDate) errors.expiryDate = 'Expiry date is required';
  else if (!isIsoDate(values.expiryDate)) errors.expiryDate = 'Expiry date must be a valid date (YYYY-MM-DD)';
  if (!errors.effectiveDate && !errors.expiryDate && values.effectiveDate && values.expiryDate) {
    if (values.effectiveDate > values.expiryDate) {
      errors.expiryDate = 'Expiry date must not be before effective date';
    }
  }
  return errors;
}

export function useSortCodeForm(
  open: boolean,
  mode: 'add' | 'edit',
  initialValues: SortCodeResponse | undefined,
  onSuccess: (code: string) => void,
) {
  const [values, setValues] = useState<FormValues>(empty);
  // The values the form opened with, so closing it can tell whether anything changed.
  const [openingValues, setOpeningValues] = useState<FormValues>(empty);
  const [errors, setErrors] = useState<FormErrors>({});

  const createMutation = useCreateSortCodeMutation();
  const updateMutation = useUpdateSortCodeMutation();
  const mutation = mode === 'add' ? createMutation : updateMutation;

  useEffect(() => {
    if (open) {
      const opening = initialValues
        ? {
            sortCode: initialValues.sortCode,
            description: initialValues.description,
            effectiveDate: initialValues.effectiveDate,
            expiryDate: initialValues.expiryDate,
          }
        : empty;
      setValues(opening);
      setOpeningValues(opening);
      setErrors({});
      createMutation.reset();
      updateMutation.reset();
    }
    // Intentionally depend only on `open`: re-initialise state every time the modal opens, not on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Changing a field clears its own error; the next save checks it again.
  const setValue = (field: keyof FormValues, value: string) => {
    setValues((v) => ({ ...v, [field]: value }));
    setErrors((current) => ({ ...current, [field]: undefined }));
  };

  const set = (field: keyof FormValues) => (e: React.ChangeEvent<HTMLInputElement>) => setValue(field, e.target.value);

  const handleSubmit = () => {
    const errs = validate(values, mode);
    if (Object.keys(errs).length > 0) {
      setErrors(errs);
      focusFirstInvalidField('.detail-side-panel');
      return;
    }
    setErrors({});

    const code = values.sortCode.toUpperCase();

    if (mode === 'add') {
      createMutation.mutate(
        {
          sortCode: code,
          description: values.description,
          effectiveDate: values.effectiveDate,
          expiryDate: values.expiryDate,
        },
        { onSuccess: () => onSuccess(code) },
      );
    } else {
      const existingCode = initialValues!.sortCode.toUpperCase();
      updateMutation.mutate(
        {
          code: existingCode,
          req: {
            description: values.description,
            effectiveDate: values.effectiveDate,
            expiryDate: values.expiryDate,
            expectedUpdateTimestamp: initialValues!.updateTimestamp,
          },
        },
        { onSuccess: () => onSuccess(existingCode) },
      );
    }
  };

  // Another user's save shows in its own dialog, not in the panel.
  const staleRecord = staleRecordFrom(mutation.error);
  const apiErrorMessage =
    mutation.isError && mutation.error && !staleRecord ? extractApiErrorMessage(mutation.error) : null;

  const isDirty = (Object.keys(values) as (keyof FormValues)[]).some((field) => values[field] !== openingValues[field]);

  return {
    values,
    errors,
    set,
    setValue,
    handleSubmit,
    isPending: mutation.isPending,
    // Any failed save, even one whose error has no message.
    saveFailed: mutation.isError,
    apiErrorMessage,
    staleRecord,
    isDirty,
  };
}
