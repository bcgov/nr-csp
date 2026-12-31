import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import TableResultsToolbar from './index';

describe('TableResultsToolbar', () => {
  it('counts one result in the singular', () => {
    render(<TableResultsToolbar totalItems={1} />);
    expect(screen.getByText('1 result found')).toBeInTheDocument();
  });

  it('counts many results with a thousands separator', () => {
    render(<TableResultsToolbar totalItems={1234} />);
    expect(screen.getByText('1,234 results found')).toBeInTheDocument();
  });

  it('names what it counts', () => {
    render(<TableResultsToolbar totalItems={3574} itemName="invoice" />);
    expect(screen.getByText('3,574 invoices found')).toBeInTheDocument();
  });

  it('shows no count while there is nothing to count, keeping the live region', () => {
    const { container } = render(<TableResultsToolbar />);
    const count = container.querySelector('.table-results-toolbar__count');
    expect(count).toHaveAttribute('aria-live', 'polite');
    expect(count).toBeEmptyDOMElement();
  });

  it('renders its actions', () => {
    render(
      <TableResultsToolbar totalItems={0}>
        <button type="button">Add sort code</button>
      </TableResultsToolbar>,
    );
    expect(screen.getByRole('button', { name: 'Add sort code' })).toBeInTheDocument();
  });
});
