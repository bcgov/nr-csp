import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, it, expect, vi } from 'vitest';

import SearchableSelect from './index';

type Status = { code: string; description: string };

const STATUSES: Status[] = [
  { code: 'APP', description: 'Approved' },
  { code: 'DFT', description: 'Draft' },
  { code: 'REJ', description: 'Rejected' },
];

type SelectProps = Partial<React.ComponentProps<typeof SearchableSelect<Status>>>;

// Holds the selection as a page does, with a button that resets it from outside the field.
function StatusField({ onChange, selectedItem: initialItem = null, ...props }: SelectProps) {
  const [status, setStatus] = useState<Status | null>(initialItem);
  return (
    <>
      <SearchableSelect
        id="status"
        titleText="Status"
        items={STATUSES}
        itemToString={(item) => item.description}
        selectedItem={status}
        onChange={(data) => {
          onChange?.(data);
          setStatus(data.selectedItem);
        }}
        {...props}
      />
      <button type="button" onClick={() => setStatus(null)}>
        Clear filters
      </button>
    </>
  );
}

function renderField(props: SelectProps = {}) {
  const onChange = vi.fn();
  const { container } = render(<StatusField onChange={onChange} {...props} />);
  return { onChange, container, input: screen.getByRole('combobox', { name: 'Status' }), user: userEvent.setup() };
}

const optionLabels = () => screen.queryAllByRole('option').map((option) => option.textContent);

describe('SearchableSelect — rendering', () => {
  it('names the input after its title and invites a search', () => {
    const { input } = renderField();
    expect(input).toHaveAttribute('placeholder', 'Search and select...');
    expect(input).toHaveValue('');
  });

  it('shows the selected item', () => {
    const { input } = renderField({ selectedItem: STATUSES[1] });
    expect(input).toHaveValue('Draft');
  });

  it('lists plain text items as they are', async () => {
    render(<SearchableSelect id="grade" titleText="Grade" items={['B', 'C']} onChange={vi.fn()} />);
    await userEvent.click(screen.getByRole('combobox', { name: 'Grade' }));
    expect(optionLabels()).toEqual(['B', 'C']);
  });

  it('applies the searchable-select class plus any custom class', () => {
    const { container } = renderField({ className: 'extra' });
    expect(container.querySelector('.searchable-select.extra')).toBeInTheDocument();
  });

  it('marks the input invalid and describes it with the error', () => {
    const { input } = renderField({ invalid: true, invalidText: 'Status is required' });
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAccessibleDescription('Status is required');
  });

  it('does not open or mark an error when disabled', async () => {
    const { input, user } = renderField({ disabled: true, invalid: true });
    await user.click(input);
    expect(input).toBeDisabled();
    expect(input).not.toHaveAttribute('aria-invalid');
    expect(optionLabels()).toEqual([]);
  });

  it('shows a read-only value without letting it change', async () => {
    const { input, onChange, user } = renderField({ readOnly: true, selectedItem: STATUSES[0] });
    await user.click(input);
    await user.keyboard('dra{ArrowDown}{Enter}');
    expect(input).toHaveValue('Approved');
    expect(optionLabels()).toEqual([]);
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe('SearchableSelect — typing', () => {
  it('narrows the list to the names that contain the text, whatever its case, and marks the match', async () => {
    const { input, container, user } = renderField();
    await user.type(input, 'RAF');
    expect(optionLabels()).toEqual(['Draft']);
    expect(container.querySelector('.searchable-select__match')).toHaveTextContent('raf');
  });

  it('finds an item by its code, and Enter chooses it', async () => {
    const { input, onChange, user } = renderField();
    await user.type(input, 'dft');
    expect(optionLabels()).toEqual(['Draft']);
    await user.keyboard('{Enter}');
    expect(onChange).toHaveBeenLastCalledWith({ selectedItem: STATUSES[1] });
    expect(input).toHaveValue('Draft');
  });

  it('ignores spaces around the text', async () => {
    const { input, onChange, user } = renderField();
    await user.type(input, 'draft {Enter}');
    expect(onChange).toHaveBeenLastCalledWith({ selectedItem: STATUSES[1] });
  });

  it('lists every item when opened on a chosen one, and typing replaces its name', async () => {
    const { input, user } = renderField({ selectedItem: STATUSES[0] });
    await user.click(input);
    expect(optionLabels()).toEqual(['Approved', 'Draft', 'Rejected']);
    expect(screen.queryByText('Approved', { selector: '.searchable-select__match' })).not.toBeInTheDocument();
    await user.keyboard('rej');
    expect(input).toHaveValue('rej');
    expect(optionLabels()).toEqual(['Rejected']);

    // Again after choosing, while the field still has focus.
    await user.keyboard('{Enter}');
    await user.click(input);
    await user.keyboard('dra');
    expect(input).toHaveValue('dra');
  });

  it('puts the chosen item back on Tab when the text matches nothing', async () => {
    const { input, onChange, user } = renderField({ selectedItem: STATUSES[0] });
    await user.clear(input);
    await user.type(input, 'zzz');
    expect(optionLabels()).toEqual([]);
    await user.tab();
    expect(input).toHaveValue('Approved');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('empties the field on Tab when the text matches nothing and nothing was chosen', async () => {
    const { input, onChange, user } = renderField();
    await user.type(input, 'zzz');
    await user.tab();
    expect(input).toHaveValue('');
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe('SearchableSelect — Enter on text that matches nothing', () => {
  it('clears the chosen item', async () => {
    const { input, onChange, user } = renderField({ selectedItem: STATUSES[0] });
    await user.clear(input);
    await user.type(input, 'zzz{Enter}');
    expect(onChange).toHaveBeenCalledExactlyOnceWith({ selectedItem: null });
    expect(input).toHaveValue('');
  });

  it('leaves All in place', async () => {
    const { input, onChange, user } = renderField({ allOptionLabel: 'All' });
    await user.clear(input);
    await user.type(input, 'zzz{Enter}');
    await user.tab();
    expect(onChange).not.toHaveBeenCalled();
    expect(input).toHaveValue('All');
  });
});

describe('SearchableSelect — choosing', () => {
  it('reports the clicked item', async () => {
    const { input, onChange, user } = renderField();
    await user.click(input);
    await user.click(screen.getByRole('option', { name: 'Rejected' }));
    expect(onChange).toHaveBeenCalledExactlyOnceWith({ selectedItem: STATUSES[2] });
  });

  it('moves with the arrow keys and chooses with Enter', async () => {
    const { input, onChange, user } = renderField();
    await user.click(input);
    await user.keyboard('{ArrowDown}{ArrowDown}{Enter}');
    expect(onChange).toHaveBeenCalledExactlyOnceWith({ selectedItem: STATUSES[1] });
    expect(optionLabels()).toEqual([]);
  });

  it('closes on Escape and keeps the chosen item', async () => {
    const { input, onChange, user } = renderField({ selectedItem: STATUSES[0] });
    await user.click(input);
    await user.keyboard('{Escape}');
    expect(optionLabels()).toEqual([]);
    expect(input).toHaveValue('Approved');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('reports null when the clear button empties it', async () => {
    const { input, onChange, user } = renderField({ selectedItem: STATUSES[0] });
    await user.click(screen.getByRole('button', { name: 'Clear selected item' }));
    expect(onChange).toHaveBeenCalledExactlyOnceWith({ selectedItem: null });
    expect(input).toHaveValue('');
  });

  it('takes the same item again after the page resets the field', async () => {
    const { input, onChange, user } = renderField({ allOptionLabel: 'All' });
    await user.click(input);
    await user.click(screen.getByRole('option', { name: 'Draft' }));
    await user.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(input).toHaveValue('All');
    // The reset is the page's own change, so it isn't reported back.
    expect(onChange).toHaveBeenCalledTimes(1);

    await user.click(input);
    await user.click(screen.getByRole('option', { name: 'Draft' }));
    expect(onChange).toHaveBeenCalledTimes(2);
    expect(input).toHaveValue('Draft');
  });
});

describe('SearchableSelect — All option', () => {
  it('shows All while nothing is chosen, with nothing to clear', () => {
    const { input, container } = renderField({ allOptionLabel: 'All' });
    expect(input).toHaveValue('All');
    expect(container.querySelector('.searchable-select--all')).toBeInTheDocument();
  });

  it('lists All first and reports null for it', async () => {
    const { input, onChange, user } = renderField({ allOptionLabel: 'All', selectedItem: STATUSES[0] });
    await user.click(input);
    expect(optionLabels()).toEqual(['All', 'Approved', 'Draft', 'Rejected']);
    await user.click(screen.getByRole('option', { name: 'All' }));
    expect(onChange).toHaveBeenCalledExactlyOnceWith({ selectedItem: null });
    expect(input).toHaveValue('All');
  });

  it.each([
    ['l', 'L'],
    ['h', 'H'],
    ['all', null],
  ])('takes the option typed in full on Enter, not the first that contains it: %s', async (typedText, expected) => {
    const onChange = vi.fn();
    const user = userEvent.setup();
    render(
      <SearchableSelect
        id="grade"
        titleText="Grade"
        allOptionLabel="All"
        items={['BH', 'H', 'L']}
        selectedItem="BH"
        onChange={onChange}
      />,
    );
    await user.click(screen.getByRole('combobox', { name: 'Grade' }));
    await user.keyboard(`${typedText}{Enter}`);
    expect(onChange).toHaveBeenCalledExactlyOnceWith({ selectedItem: expected });
  });

  it('takes a partial match over All on Enter', async () => {
    const { input, onChange, user } = renderField({
      allOptionLabel: 'All',
      items: [{ code: 'BAL', description: 'Balsam' }],
    });
    await user.click(input);
    await user.keyboard('al{Enter}');
    expect(onChange).toHaveBeenCalledExactlyOnceWith({ selectedItem: { code: 'BAL', description: 'Balsam' } });
  });

  it('shows All again when its own text is deleted', async () => {
    const { input, onChange, user } = renderField({ allOptionLabel: 'All' });
    await user.clear(input);
    await user.tab();
    expect(input).toHaveValue('All');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('goes back to All when the text is deleted', async () => {
    const { input, onChange, user } = renderField({ allOptionLabel: 'All', selectedItem: STATUSES[0] });
    await user.clear(input);
    await user.tab();
    expect(onChange).toHaveBeenCalledExactlyOnceWith({ selectedItem: null });
    expect(input).toHaveValue('All');
  });
});
