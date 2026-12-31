import { Loading } from '@carbon/react';

/** A button's icon while its action runs, as in LEXIS. The button's label says what is running. */
const PendingIcon = ({ className }: { className?: string }) => (
  // Carbon's icon class puts the spinner where the button's icon goes, clear of the label.
  <Loading small withOverlay={false} description="" className={className} />
);

export default PendingIcon;
