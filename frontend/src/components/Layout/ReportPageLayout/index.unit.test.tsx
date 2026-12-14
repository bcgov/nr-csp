import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import ReportPageLayout from './index';

vi.mock('@/components/core/PageTitle', () => ({
  default: ({ title, subtitle }: { title: string; subtitle: string }) => (
    <>
      <h1>{title}</h1>
      <p>{subtitle}</p>
    </>
  ),
}));

const report = {
  outputFormat: 'PDF' as const,
  setOutputFormat: vi.fn(),
  formErrors: [],
  warnings: [],
  notice: null,
  dismissNotice: vi.fn(),
  isGenerating: false,
};

const renderLayout = (overrides: Partial<typeof report> | Record<string, unknown> = {}) => {
  const onGenerate = vi.fn();
  const onClear = vi.fn();
  render(
    <ReportPageLayout
      title="R99 - Sample report"
      subtitle="What the report shows."
      report={{ ...report, ...overrides }}
      onGenerate={onGenerate}
      onClear={onClear}
      fields={<label htmlFor="sample">Sample field</label>}
    />,
  );
  return { onGenerate, onClear };
};

describe('ReportPageLayout', () => {
  it('shows the title, the subtitle, the options and the output format', () => {
    renderLayout();
    expect(screen.getByRole('heading', { level: 1, name: 'R99 - Sample report' })).toBeInTheDocument();
    expect(screen.getByText('What the report shows.')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'R99 - Sample report options' })).toBeInTheDocument();
    expect(screen.getByText('Sample field')).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: /output format/i })).toHaveTextContent('PDF');
  });

  it('runs and clears the report', () => {
    const { onGenerate, onClear } = renderLayout();
    fireEvent.click(screen.getByRole('button', { name: 'Generate report' }));
    fireEvent.click(screen.getByRole('button', { name: 'Clear all' }));
    expect(onGenerate).toHaveBeenCalledTimes(1);
    expect(onClear).toHaveBeenCalledTimes(1);
  });

  it('changes the output format', () => {
    const setOutputFormat = vi.fn();
    renderLayout({ setOutputFormat });
    fireEvent.click(screen.getByRole('combobox', { name: /output format/i }));
    fireEvent.click(screen.getByRole('option', { name: 'CSV' }));
    expect(setOutputFormat).toHaveBeenCalledWith('CSV');
  });

  it('offers PDF, CSV and XLS, as legacy did', () => {
    const setOutputFormat = vi.fn();
    renderLayout({ setOutputFormat });
    fireEvent.click(screen.getByRole('combobox', { name: /output format/i }));
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual(['PDF', 'CSV', 'XLS']);
    fireEvent.click(screen.getByRole('option', { name: 'XLS' }));
    expect(setOutputFormat).toHaveBeenCalledWith('XLS');
  });

  it('disables both actions while the report runs', () => {
    renderLayout({ isGenerating: true });
    expect(screen.getByRole('button', { name: /generating report/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Clear all' })).toBeDisabled();
  });

  it('shows form errors and warnings above the options', () => {
    renderLayout({ formErrors: ['Pick a filter'], warnings: ['Large range'] });
    expect(screen.getByText('Pick a filter')).toBeInTheDocument();
    expect(screen.getByText('Large range')).toBeInTheDocument();
  });

  it('shows the result notice and lets the user close it', () => {
    const dismissNotice = vi.fn();
    renderLayout({ notice: { kind: 'success', title: 'Report downloaded.', message: 'R99.csv' }, dismissNotice });
    expect(screen.getByText('Report downloaded.')).toBeInTheDocument();
    expect(screen.getByText('R99.csv')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /close/i }));
    expect(dismissNotice).toHaveBeenCalledTimes(1);
  });
});
