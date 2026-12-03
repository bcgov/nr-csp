import React from 'react';

import DateInput from '@/components/Form/DateInput';
import RequiredLabel from '@/components/Form/RequiredLabel';
import SingleSelect from '@/components/Form/SingleSelect';
import TaggedMultiSelect from '@/components/Form/TaggedMultiSelect';
import ReportPageLayout from '@/components/Layout/ReportPageLayout';
import { useEndDateAutoFill } from '@/hooks/useEndDateAutoFill';
import { type ReportFormat, useReportGeneration } from '@/hooks/useReportGeneration';
import { type LookupItemResponse, useMaturityCodesWithCantsQuery } from '@/services/lookup.service';
import { useR12ReportMutation } from '@/services/r12.service';
import { type SelectItem, TIME_FRAME_ITEMS, formatDate, itemToString, lookupDescriptionToString } from '@/utils/report';
import { validateR12 } from '@/validations/reports/r12';

import { MESSAGE_KEY_TO_FIELD } from './messageKeyMap';

const REPORT_YEAR_START = 2000;
const currentYear = new Date().getFullYear();
// Newest year first, matching the legacy CSP app — recent years are the common
// case, so they should not need scrolling.
const YEAR_ITEMS: SelectItem[] = Array.from({ length: currentYear - REPORT_YEAR_START + 1 }, (_, i) => {
  const y = String(currentYear - i);
  return { id: y, label: y };
});

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];
const MONTH_ITEMS: SelectItem[] = MONTH_NAMES.map((name, i) => ({
  id: String(i + 1),
  label: `${String(i + 1).padStart(2, '0')} - ${name}`,
}));

export function R12CfpaExtractPage() {
  const report = useReportGeneration(useR12ReportMutation(), MESSAGE_KEY_TO_FIELD);
  const { fieldErrors, clearFieldError } = report;

  const { data: maturityItems = [], isLoading: maturityLoading } = useMaturityCodesWithCantsQuery();

  const [year, setYear] = React.useState('');
  const [month, setMonth] = React.useState('');
  const [dateFrom, setDateFrom] = React.useState<Date | null>(null);
  const [dateTo, setDateTo] = React.useState<Date | null>(null);
  const [timeFrame, setTimeFrame] = React.useState('');
  const [selectedMaturities, setSelectedMaturities] = React.useState<LookupItemResponse[]>([]);
  // Incrementing this forces all DateInputs to remount (clears flatpickr) on Clear all.
  const [dateKey, setDateKey] = React.useState(0);

  useEndDateAutoFill({
    startDate: dateFrom,
    timeFrame,
    setEndDate: setDateTo,
    clearEndDateError: () => clearFieldError('endDate'),
  });

  const buildRequest = (reportFormat: ReportFormat) => ({
    reportFormat,
    ...(year && { year: Number.parseInt(year, 10) }),
    ...(month && { month: Number.parseInt(month, 10) }),
    ...(dateFrom && { dateFrom: formatDate(dateFrom) }),
    ...(dateTo && { dateTo: formatDate(dateTo) }),
    ...(timeFrame && { timeFrame }),
    ...(selectedMaturities.length > 0 && { logSaleTypeCode: selectedMaturities.map((m) => m.code).join(',') }),
  });

  const handleGenerate = () => report.generate(validateR12(year, dateFrom, dateTo, timeFrame), buildRequest);

  const handleClear = () => {
    setYear('');
    setMonth('');
    setDateFrom(null);
    setDateTo(null);
    setTimeFrame('');
    setSelectedMaturities([]);
    report.reset();
    setDateKey((prev) => prev + 1);
  };

  return (
    <ReportPageLayout
      title="R12 - CFPA detailed data extract"
      subtitle="Extract every invoice line for a year, a month or a date range."
      report={report}
      onGenerate={handleGenerate}
      onClear={handleClear}
      fields={
        <>
          <SingleSelect
            id="report-year"
            titleText={<RequiredLabel>Report year</RequiredLabel>}
            label="Select"
            items={YEAR_ITEMS}
            selectedItem={YEAR_ITEMS.find((i) => i.id === year) ?? null}
            itemToString={itemToString}
            onChange={({ selectedItem }) => setYear(selectedItem?.id ?? '')}
          />
          <SingleSelect
            id="report-month"
            titleText={<RequiredLabel>Report month</RequiredLabel>}
            label="Select"
            items={MONTH_ITEMS}
            selectedItem={MONTH_ITEMS.find((i) => i.id === month) ?? null}
            itemToString={itemToString}
            onChange={({ selectedItem }) => setMonth(selectedItem?.id ?? '')}
          />
          {/* A date range starts its own row, apart from the report year and month. */}
          <div className="report-page__row-start">
            <DateInput
              key={`start-date-${dateKey}`}
              id="start-date"
              labelText={<RequiredLabel>Start date</RequiredLabel>}
              invalid={!!fieldErrors.startDate}
              invalidText={fieldErrors.startDate}
              onChange={(dates) => {
                setDateFrom(dates[0] ?? null);
                clearFieldError('startDate');
              }}
            />
          </div>
          <DateInput
            key={`end-date-${dateKey}`}
            id="end-date"
            labelText={<RequiredLabel>End date</RequiredLabel>}
            value={dateTo ?? undefined}
            invalid={!!fieldErrors.endDate}
            invalidText={fieldErrors.endDate}
            onChange={(dates) => {
              setDateTo(dates[0] ?? null);
              clearFieldError('endDate');
              // Manually editing end date breaks its link to time frame — reset
              // the selector back to "Select..."
              if (timeFrame) setTimeFrame('');
            }}
          />
          <SingleSelect
            id="time-frame"
            titleText={<RequiredLabel>Time frame</RequiredLabel>}
            label=""
            items={TIME_FRAME_ITEMS}
            selectedItem={TIME_FRAME_ITEMS.find((i) => i.id === timeFrame) ?? null}
            itemToString={itemToString}
            invalid={!!fieldErrors.timeFrame}
            invalidText={fieldErrors.timeFrame}
            onChange={({ selectedItem }) => {
              setTimeFrame(selectedItem?.id ?? '');
              clearFieldError('timeFrame');
            }}
          />
          <TaggedMultiSelect
            id="maturity"
            titleText="Maturity"
            placeholder="Search and select..."
            items={maturityItems}
            selectedItems={selectedMaturities}
            disabled={maturityLoading}
            itemToString={lookupDescriptionToString}
            itemToKey={(m) => m.code}
            onChange={({ selectedItems }) => setSelectedMaturities(selectedItems ?? [])}
          />
        </>
      }
    />
  );
}
