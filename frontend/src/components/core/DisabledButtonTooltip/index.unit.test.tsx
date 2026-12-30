import { Button } from '@carbon/react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import DisabledButtonTooltip from './index';

describe('DisabledButtonTooltip', () => {
  it('explains a disabled button on hover and keyboard focus', async () => {
    render(
      <DisabledButtonTooltip disabled description="Add a line item before you submit.">
        <Button disabled>Submit</Button>
      </DisabledButtonTooltip>,
    );

    const button = screen.getByRole('button', { name: 'Submit' });
    const trigger = button.parentElement as HTMLElement;
    expect(button).toBeDisabled();
    expect(trigger).toHaveAttribute('tabindex', '0');

    await userEvent.hover(trigger);
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Add a line item before you submit.');

    await userEvent.unhover(trigger);
    await userEvent.tab();
    expect(trigger).toHaveFocus();
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Add a line item before you submit.');
  });

  it.each([
    ['the button is enabled', false, 'Add a line item before you submit.'],
    ['there is no reason to give', true, undefined],
  ])('adds nothing while %s', (_case, disabled, description) => {
    render(
      <DisabledButtonTooltip disabled={disabled} description={description}>
        <Button disabled={disabled}>Submit</Button>
      </DisabledButtonTooltip>,
    );

    expect(screen.getByRole('button', { name: 'Submit' }).parentElement).not.toHaveClass('disabled-button-tooltip');
  });
});
