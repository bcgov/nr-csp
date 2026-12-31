import type { ReactNode } from 'react';

import './index.scss';

const isBlank = (value: ReactNode): boolean =>
  value === null || value === undefined || (typeof value === 'string' && ['', '—'].includes(value.trim()));

/** A read-only value. A blank one shows an em dash, announced to screen readers as "Not provided". */
const DisplayValue = ({ value }: { value: ReactNode }) =>
  isBlank(value) ? (
    <span className="display-value--empty">
      <span aria-hidden="true">—</span>
      <span className="cds--visually-hidden">Not provided</span>
    </span>
  ) : (
    value
  );

export default DisplayValue;
