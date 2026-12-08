import { DesignResearch } from '@carbon/pictograms-react';
import { useId, type ReactNode } from 'react';

import './index.scss';

type EmptyStateProps = {
  title: ReactNode;
  description: ReactNode;
  action?: ReactNode;
  headingLevel?: 1 | 2 | 3 | 4;
  role?: 'region' | 'status' | 'alert';
  className?: string;
};

/** LEXIS's centred empty state: a pictogram, a title, a short description and an optional action. */
const EmptyState = ({ title, description, action, headingLevel = 2, role, className }: EmptyStateProps) => {
  const generatedId = useId().replaceAll(':', '');
  const titleId = `empty-state-title-${generatedId}`;
  const descriptionId = `empty-state-description-${generatedId}`;
  const Heading = `h${headingLevel}` as 'h1' | 'h2' | 'h3' | 'h4';

  return (
    <section
      className={['empty-state', className].filter(Boolean).join(' ')}
      role={role}
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
    >
      <div className="empty-state__pictogram" aria-hidden="true">
        <DesignResearch width={48} height={48} />
      </div>
      <Heading id={titleId} className="empty-state__title">
        {title}
      </Heading>
      <div id={descriptionId} className="empty-state__description">
        {description}
      </div>
      {action ? <div className="empty-state__action">{action}</div> : null}
    </section>
  );
};

export default EmptyState;
