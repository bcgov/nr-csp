import { Button, Dropdown, InlineNotification, Loading } from '@carbon/react';

import PageTitle from '@/components/core/PageTitle';

import type { ReportFormat, ReportGeneration } from '@/hooks/useReportGeneration';
import type { ReactNode } from 'react';

import './index.scss';

const OUTPUT_FORMATS: ReportFormat[] = ['PDF', 'CSV'];

const PendingIcon = () => <Loading small withOverlay={false} description="" />;

interface ReportPageLayoutProps {
  title: string;
  subtitle: string;
  report: Pick<
    ReportGeneration,
    'outputFormat' | 'setOutputFormat' | 'formErrors' | 'warnings' | 'notice' | 'dismissNotice' | 'isGenerating'
  >;
  onGenerate: () => void;
  onClear: () => void;
  /** The report's options, laid out in the grid before Output format. */
  fields: ReactNode;
  /** Full-width sections between the options and the actions. */
  children?: ReactNode;
}

export default function ReportPageLayout({
  title,
  subtitle,
  report,
  onGenerate,
  onClear,
  fields,
  children,
}: ReportPageLayoutProps) {
  const { outputFormat, setOutputFormat, formErrors, warnings, notice, dismissNotice, isGenerating } = report;

  return (
    <div className="report-page">
      <PageTitle title={title} subtitle={subtitle} />
      <section className="report-page__panel" aria-label={`${title} options`} aria-busy={isGenerating}>
        {formErrors.map((message, i) => (
          <InlineNotification
            key={`error-${i}`}
            kind="error"
            lowContrast
            title="Validation error"
            subtitle={message}
            hideCloseButton
          />
        ))}
        {warnings.map((message, i) => (
          <InlineNotification
            key={`warning-${i}`}
            kind="warning"
            lowContrast
            title="Warning"
            subtitle={message}
            hideCloseButton
          />
        ))}
        <div className="report-page__fields">
          {fields}
          <Dropdown
            id="output-format"
            titleText="Output format"
            label=""
            items={OUTPUT_FORMATS}
            selectedItem={outputFormat}
            onChange={({ selectedItem }) => setOutputFormat(selectedItem ?? 'PDF')}
          />
        </div>
        {children}
        <div className="report-page__actions" role="group" aria-label="Report actions">
          <Button kind="tertiary" size="md" disabled={isGenerating} onClick={onClear}>
            Clear all
          </Button>
          <Button
            kind="primary"
            size="md"
            disabled={isGenerating}
            renderIcon={isGenerating ? PendingIcon : undefined}
            onClick={onGenerate}
          >
            {isGenerating ? 'Generating report…' : 'Generate report'}
          </Button>
        </div>
        {notice && (
          <InlineNotification
            className="report-page__notice"
            kind={notice.kind}
            lowContrast
            title={notice.title}
            subtitle={notice.subtitle}
            onCloseButtonClick={dismissNotice}
          />
        )}
      </section>
    </div>
  );
}
