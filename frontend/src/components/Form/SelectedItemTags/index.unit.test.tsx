import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';

import SelectedItemTags from './index';

function Field({ withClearAll = false }: { withClearAll?: boolean }) {
  const [items, setItems] = useState(['Apple', 'Banana', 'Cherry']);
  return (
    <div>
      <input aria-label="Fruit" />
      <SelectedItemTags
        items={items}
        itemToKey={(item) => item}
        itemToString={(item) => item}
        onRemove={(removed) => setItems((current) => current.filter((item) => item !== removed))}
        onClearAll={withClearAll ? () => setItems([]) : undefined}
      />
    </div>
  );
}

const removeButton = (item: string) => screen.getByRole('button', { name: `Remove ${item}` });

describe('SelectedItemTags', () => {
  it('moves focus to the next tag, then to the field once none are left', async () => {
    render(<Field />);
    fireEvent.click(removeButton('Banana'));
    await waitFor(() => expect(removeButton('Cherry')).toHaveFocus());
    fireEvent.click(removeButton('Cherry'));
    await waitFor(() => expect(removeButton('Apple')).toHaveFocus());
    fireEvent.click(removeButton('Apple'));
    await waitFor(() => expect(screen.getByLabelText('Fruit')).toHaveFocus());
  });

  it('clears every tag and moves focus to the field', async () => {
    render(<Field withClearAll />);
    fireEvent.click(screen.getByRole('button', { name: 'Clear all' }));
    expect(screen.queryByText('Apple')).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText('Fruit')).toHaveFocus());
  });
});
