import { Tooltip } from '@carbon/react';

import type { ReactElement } from 'react';

import './index.scss';

type DisabledButtonTooltipProps = {
  disabled: boolean;
  /** Why the button is disabled. */
  description?: string;
  children: ReactElement;
};

/** LEXIS's reason on a disabled button, on hover and keyboard focus, which the button itself can't take. */
const DisabledButtonTooltip = ({ disabled, description, children }: DisabledButtonTooltipProps) => {
  if (!disabled || !description) return children;

  return (
    <Tooltip align="top" autoAlign className="disabled-button-tooltip-popover" description={description}>
      <span className="disabled-button-tooltip" tabIndex={0} aria-disabled="true">
        {children}
      </span>
    </Tooltip>
  );
};

export default DisabledButtonTooltip;
