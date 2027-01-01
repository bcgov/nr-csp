import { Search } from '@carbon/icons-react';
import { Button } from '@carbon/react';

import { AppNotification } from '@/components/core/AppNotification';
import PageTitle from '@/components/core/PageTitle';
import { focusFirstInvalidField } from '@/utils/focusFirstInvalidField';

import type { ReactNode } from 'react';

import './index.scss';

interface SearchPageLayoutProps {
  title: string;
  subtitle: string;
  /** The page's latest action result, shown under the title. */
  notice?: ReactNode;
  filters: ReactNode;
  onSearch: () => void;
  onClear: () => void;
  error?: string | null;
  children: ReactNode;
}

export default function SearchPageLayout({
  title,
  subtitle,
  notice,
  filters,
  onSearch,
  onClear,
  error,
  children,
}: SearchPageLayoutProps) {
  return (
    <div className="search-page">
      <PageTitle title={title} subtitle={subtitle} />
      {notice && <div className="search-page__notice">{notice}</div>}
      <form
        role="search"
        aria-label={title}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          // CSP date fields validate ISO dates themselves. Carbon's native pattern expects MM/DD/YYYY.
          if (event.currentTarget.querySelector('input[aria-invalid="true"]')) {
            focusFirstInvalidField('.search-page__filters');
          } else {
            onSearch();
          }
        }}
      >
        <div className="search-page__filters">{filters}</div>
        <div className="search-page__actions">
          <Button kind="tertiary" size="md" type="button" onClick={onClear}>
            Clear filters
          </Button>
          <Button kind="primary" size="md" type="submit" renderIcon={Search}>
            Search
          </Button>
        </div>
      </form>
      {error && (
        <div className="search-page__error">
          <AppNotification kind="error" role="alert" title="Search failed" subtitle={error} />
        </div>
      )}
      <section className="search-page__results" aria-label={`${title} results`}>
        {children}
      </section>
    </div>
  );
}
