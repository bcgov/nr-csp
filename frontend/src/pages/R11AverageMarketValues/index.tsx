import { Checkbox } from '@carbon/react';
import React from 'react';

import DateInput from '@/components/Form/DateInput';
import RequiredLabel from '@/components/Form/RequiredLabel';
import SingleSelect from '@/components/Form/SingleSelect';
import TaggedMultiSelect from '@/components/Form/TaggedMultiSelect';
import ReportPageLayout from '@/components/Layout/ReportPageLayout';
import { useEndDateAutoFill } from '@/hooks/useEndDateAutoFill';
import { type ReportFormat, useReportGeneration } from '@/hooks/useReportGeneration';
import { type LookupItemResponse, useMaturityCodesNoCantsQuery } from '@/services/lookup.service';
import { useR11ReportMutation } from '@/services/r11.service';
import {
  TIME_FRAME_ITEMS,
  HARDCODED_MODELLING_CODE_ITEMS,
  formatDate,
  itemToString,
  lookupDescriptionToString,
} from '@/utils/report';
import { validateR11 } from '@/validations/reports/r11';

import { MESSAGE_KEY_TO_FIELD } from './messageKeyMap';

export function R11AverageMarketValuesPage() {
  const report = useReportGeneration(useR11ReportMutation(), MESSAGE_KEY_TO_FIELD);
  const { fieldErrors, clearFieldError } = report;

  const { data: maturityItems = [], isLoading: maturityLoading } = useMaturityCodesNoCantsQuery();
  const modellingCodeItems = HARDCODED_MODELLING_CODE_ITEMS;

  const [dateFrom, setDateFrom] = React.useState<Date | null>(null);
  const [dateTo, setDateTo] = React.useState<Date | null>(null);
  const [timeFrame, setTimeFrame] = React.useState('');
  const [selectedMaturities, setSelectedMaturities] = React.useState<LookupItemResponse[]>([]);
  const [selectedModellingCode, setSelectedModellingCode] = React.useState<LookupItemResponse | null>(null);
  const [blended, setBlended] = React.useState(false);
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
    ...(dateFrom && { dateFrom: formatDate(dateFrom) }),
    ...(dateTo && { dateTo: formatDate(dateTo) }),
    ...(timeFrame && { timeFrame }),
    ...(selectedMaturities.length > 0 && { maturityCodes: selectedMaturities.map((m) => m.code).join(',') }),
    ...(selectedModellingCode && { modelingCode: selectedModellingCode.code }),
    blended,
  });

  const handleGenerate = () =>
    report.generate(validateR11(dateFrom, dateTo, selectedModellingCode?.code ?? '', timeFrame), buildRequest);

  const handleClear = () => {
    setDateFrom(null);
    setDateTo(null);
    setTimeFrame('');
    setSelectedMaturities([]);
    setSelectedModellingCode(null);
    setBlended(false);
    report.reset();
    setDateKey((prev) => prev + 1);
  };

  return (
    <ReportPageLayout
      title="R11 - Average market values (AMV) report"
      subtitle="Show average market values ($/m³) by species and grade for a period."
      report={report}
      onGenerate={handleGenerate}
      onClear={handleClear}
      fields={
        <>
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
              // the selector back to "Select..." so it doesn't imply it's still driving the value.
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
            onChange={({ selectedItem }) => setTimeFrame(selectedItem?.id ?? '')}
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
          <SingleSelect
            id="report-type"
            titleText={<RequiredLabel>Report type</RequiredLabel>}
            label=""
            items={modellingCodeItems}
            selectedItem={selectedModellingCode}
            disabled={false}
            itemToString={lookupDescriptionToString}
            invalid={!!fieldErrors.modelingCode}
            invalidText={fieldErrors.modelingCode}
            onChange={({ selectedItem }) => {
              setSelectedModellingCode(selectedItem ?? null);
              clearFieldError('modelingCode');
            }}
          />
          <Checkbox
            className="report-page__checkbox"
            id="blended"
            labelText="Blended"
            checked={blended}
            onChange={(_e, { checked }) => setBlended(checked)}
          />
        </>
      }
    />
  );
}
