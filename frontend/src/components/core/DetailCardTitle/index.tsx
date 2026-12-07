import type { CarbonIconType } from '@carbon/icons-react';
import type { ComponentPropsWithoutRef } from 'react';

import './index.scss';

type DetailCardTitleProps = ComponentPropsWithoutRef<'h2'> & {
  icon?: CarbonIconType;
};

/** A record card's title, as in LEXIS: an h2 in heading-03, led by a 24px icon. */
const DetailCardTitle = ({ icon: Icon, className, children, ...props }: DetailCardTitleProps) => (
  <h2 {...props} className={['detail-tile-title', className].filter(Boolean).join(' ')}>
    {Icon && <Icon size={24} aria-hidden="true" />}
    {children}
  </h2>
);

export default DetailCardTitle;
