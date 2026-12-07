import { useEffect, useId, type ComponentPropsWithoutRef, type ReactNode } from 'react';

import { usePageTitle } from '@/context/pageTitle/usePageTitle';

import './index.scss';

type PageHeaderProps = Omit<ComponentPropsWithoutRef<'header'>, 'title'> & {
  title: string;
  subtitle?: ReactNode;
  status?: ReactNode;
  actions?: ReactNode;
  actionsLabel?: string;
};

/**
 * LEXIS's record page heading: the page's single h1 with its status beside it, a subtitle below
 * and the page actions on the right. The browser tab is named after the title.
 */
const PageHeader = ({
  title,
  subtitle,
  status,
  actions,
  actionsLabel = 'Page actions',
  className,
  ...headerProps
}: PageHeaderProps) => {
  const generatedId = useId().replaceAll(':', '');
  const headingId = `page-header-title-${generatedId}`;
  const subtitleId = `page-header-subtitle-${generatedId}`;
  const { setPageTitle } = usePageTitle();

  useEffect(() => {
    setPageTitle(title, 2);
  }, [title, setPageTitle]);

  return (
    <header
      {...headerProps}
      className={['page-header', className].filter(Boolean).join(' ')}
      aria-labelledby={headingId}
      aria-describedby={subtitle ? subtitleId : undefined}
    >
      <div className="page-header__top">
        {/* The subtitle stays under the title when the actions wrap below on narrow screens. */}
        <div className="page-header__heading">
          <div className="page-header__title-group">
            <h1 id={headingId} className="page-header__title">
              {title}
            </h1>
            {status ? <div className="page-header__status">{status}</div> : null}
          </div>
          {subtitle ? (
            <p id={subtitleId} className="page-header__subtitle">
              {subtitle}
            </p>
          ) : null}
        </div>
        {actions ? (
          <div className="page-header__actions" role="group" aria-label={actionsLabel}>
            {actions}
          </div>
        ) : null}
      </div>
    </header>
  );
};

export default PageHeader;
