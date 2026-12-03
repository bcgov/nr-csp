import { TableToolbar, TableToolbarContent } from '@carbon/react';

import type { FC, ReactNode } from 'react';

import './index.scss';

interface TableResultsToolbarProps {
  /** Leave undefined while there is nothing to count, such as before the first search. */
  totalItems?: number;
  children?: ReactNode;
}

const formatResultCount = (totalItems: number): string =>
  `${new Intl.NumberFormat('en-CA').format(totalItems)} result${totalItems === 1 ? '' : 's'} found`;

/** The bar above a results table: the result count on the left and the table's actions on the right. */
// Carbon's TableToolbar drops a className, so a wrapper carries the styles.
const TableResultsToolbar: FC<TableResultsToolbarProps> = ({ totalItems, children }) => (
  <div className="table-results-toolbar">
    <TableToolbar>
      <TableToolbarContent>
        {/* Stays mounted so a new count is announced after each load. */}
        <p className="table-results-toolbar__count" aria-live="polite" aria-atomic="true">
          {totalItems === undefined ? null : formatResultCount(totalItems)}
        </p>
        {children ? <div className="table-results-toolbar__actions">{children}</div> : null}
      </TableToolbarContent>
    </TableToolbar>
  </div>
);

export default TableResultsToolbar;
