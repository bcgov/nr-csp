import { createContext, use, type ReactNode } from 'react';

import './index.scss';

/**
 * How much of a card row a field takes, as in LEXIS. A row is four columns on large screens, two on
 * medium and one on small. Wide fields (client names, tag lists) take two columns on large screens,
 * and full fields (text areas, notes) take the whole row.
 */
export type RecordFieldSpan = 'field' | 'wide' | 'full';

const classNames = (...names: (string | false | undefined)[]) => names.filter(Boolean).join(' ');

const RecordFieldGridContext = createContext({ editing: false });

type RecordFieldGridProps = {
  /** Edit mode: fields with an `edit` control show it in place of their value. */
  editing?: boolean;
  className?: string;
  children: ReactNode;
};

/** The field layout inside a record card. View and edit render the same rows, so a field keeps its place. */
export function RecordFieldGrid({ editing = false, className, children }: RecordFieldGridProps) {
  return (
    <RecordFieldGridContext value={{ editing }}>
      <div className={classNames('record-field-grid', editing && 'record-field-grid--editing', className)}>
        {children}
      </div>
    </RecordFieldGridContext>
  );
}

/** An empty read-only value: an em dash, announced to screen readers as "Not provided". */
const EmptyValue = () => (
  <>
    <span aria-hidden="true">—</span>
    <span className="cds--visually-hidden">Not provided</span>
  </>
);

const readOnlyValue = (value: ReactNode): ReactNode => {
  if (value === null || value === undefined || (typeof value === 'string' && value.trim() === '')) {
    return <EmptyValue />;
  }
  return value;
};

type RecordFieldProps = {
  label: ReactNode;
  /** The read-only value. Blank shows "—", read as "Not provided". */
  value?: ReactNode;
  /** The control shown in edit mode, with its own label. Without it the field stays read-only. */
  edit?: ReactNode;
  span?: RecordFieldSpan;
  className?: string;
};

/** One field: its label and value, or its control in edit mode. */
export function RecordField({ label, value, edit, span = 'field', className }: RecordFieldProps) {
  const { editing } = use(RecordFieldGridContext);
  const fieldClassName = classNames('record-field', `record-field--${span}`, className);

  if (editing && edit !== undefined) {
    return <div className={classNames(fieldClassName, 'record-field--control')}>{edit}</div>;
  }

  return (
    <dl className={fieldClassName}>
      <dt className="detail-field-label">{label}</dt>
      <dd className="detail-field-value">{readOnlyValue(value)}</dd>
    </dl>
  );
}

type RecordFieldCellProps = {
  span?: RecordFieldSpan;
  className?: string;
  children: ReactNode;
};

/** A cell for content that isn't a label and value, such as a note. */
export function RecordFieldCell({ span = 'field', className, children }: RecordFieldCellProps) {
  return <div className={classNames('record-field', `record-field--${span}`, className)}>{children}</div>;
}

/** One group of fields. Every row starts on a new line, and columns it doesn't fill stay empty. */
export function RecordFieldRow({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={classNames('record-field-grid__row', className)}>{children}</div>;
}
