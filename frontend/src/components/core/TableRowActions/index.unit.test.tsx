import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import TableRowActions from './index';

describe('TableRowActions', () => {
  it('shows labelled Edit and Delete buttons that name the row', () => {
    const onEdit = vi.fn();
    const onDelete = vi.fn();
    render(<TableRowActions rowLabel="sort code A" onEdit={onEdit} onDelete={onDelete} />);

    fireEvent.click(screen.getByRole('button', { name: 'Edit sort code A' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete sort code A' }));

    expect(onEdit).toHaveBeenCalledOnce();
    expect(onDelete).toHaveBeenCalledOnce();
    expect(screen.getByText('Edit')).toBeInTheDocument();
    expect(screen.getByText('Delete')).toBeInTheDocument();
  });

  it('leaves out a button with no handler', () => {
    render(<TableRowActions rowLabel="sort code A" onEdit={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Edit sort code A' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /delete/i })).not.toBeInTheDocument();
  });

  it('renders nothing with no handlers', () => {
    const { container } = render(<TableRowActions rowLabel="sort code A" />);
    expect(container).toBeEmptyDOMElement();
  });
});
