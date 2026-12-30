import { TableToolbar, TableToolbarContent } from '@carbon/react';

import type { FC, ReactNode } from 'react';

import './index.scss';

interface TableResultsToolbarProps {
  /** Leave undefined while there is nothing to count, such as before the first search. */
  totalItems?: number;
  /** What the table lists, in the singular, such as "invoice". */
  itemName?: string;
  children?: ReactNode;
}

const formatResultCount = (totalItems: number, itemName: string): string =>
  `${new Intl.NumberFormat('en-CA').format(totalItems)} ${itemName}${totalItems === 1 ? '' : 's'} found`;

/** The bar above a results table: the result count on the left and the table's actions on the right. */
// Carbon's TableToolbar drops a className, so a wrapper carries the styles.
const TableResultsToolbar: FC<TableResultsToolbarProps> = ({ totalItems, itemName = 'result', children }) => (
  <div className="table-results-toolbar">
    <TableToolbar>
      <TableToolbarContent>
        {/* Stays mounted so a new count is announced after each load. */}
        <p className="table-results-toolbar__count" aria-live="polite" aria-atomic="true">
          {totalItems === undefined ? null : formatResultCount(totalItems, itemName)}
        </p>
        {children ? <div className="table-results-toolbar__actions">{children}</div> : null}
      </TableToolbarContent>
    </TableToolbar>
  </div>
);

export default TableResultsToolbar;
