import { Edit, TrashCan } from '@carbon/icons-react';
import { Button } from '@carbon/react';

import type { FC, MouseEventHandler } from 'react';

import './index.scss';

interface TableRowActionsProps {
  /** Names the row for screen readers, e.g. "sort code A" gives "Edit sort code A". */
  rowLabel: string;
  /** Omit to hide Edit. */
  onEdit?: MouseEventHandler<HTMLButtonElement>;
  /** Omit to hide Delete. */
  onDelete?: MouseEventHandler<HTMLButtonElement>;
  /** E.g. while an editor panel is open. */
  disabled?: boolean;
}

/** Labelled Edit and Delete buttons for a table row. */
const TableRowActions: FC<TableRowActionsProps> = ({ rowLabel, onEdit, onDelete, disabled }) => {
  if (!onEdit && !onDelete) return null;
  return (
    <div className="table-row-actions">
      {onEdit && (
        <Button
          kind="ghost"
          size="md"
          renderIcon={Edit}
          disabled={disabled}
          aria-label={`Edit ${rowLabel}`}
          onClick={onEdit}
        >
          Edit
        </Button>
      )}
      {onDelete && (
        <Button
          kind="danger--ghost"
          size="md"
          renderIcon={TrashCan}
          disabled={disabled}
          aria-label={`Delete ${rowLabel}`}
          onClick={onDelete}
        >
          Delete
        </Button>
      )}
    </div>
  );
};

export default TableRowActions;
