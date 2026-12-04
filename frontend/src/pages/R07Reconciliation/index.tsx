import { Checkbox, TextInput } from '@carbon/react';
import React from 'react';

import ClientAutocomplete, { type ClientLocationResponse } from '@/components/Form/ClientAutocomplete';
import ClientNumberAutocomplete from '@/components/Form/ClientNumberAutocomplete';
import DateInput from '@/components/Form/DateInput';
import RequiredLabel from '@/components/Form/RequiredLabel';
import SingleSelect from '@/components/Form/SingleSelect';
import TaggedMultiSelect from '@/components/Form/TaggedMultiSelect';
import ReportPageLayout from '@/components/Layout/ReportPageLayout';
import { useEndDateAutoFill } from '@/hooks/useEndDateAutoFill';
import { type ReportFormat, useReportGeneration } from '@/hooks/useReportGeneration';
import {
  type LookupItemResponse,
  useInvoiceStatusesQuery,
  useInvoiceTypesQuery,
  useMaturityCodesNoCantsQuery,
  useSubmissionStatusesQuery,
} from '@/services/lookup.service';
import { useR07ReportMutation } from '@/services/r07.service';
import {
  TIME_FRAME_ITEMS,
  formatDate,
  formatYearMonth,
  itemToString,
  lookupItemToString,
  lookupDescriptionToString,
} from '@/utils/report';
import { validateR07 } from '@/validations/reports/r07';

import { MESSAGE_KEY_TO_FIELD } from './messageKeyMap';

export function R07ReconciliationPage() {
  const report = useReportGeneration(useR07ReportMutation(), MESSAGE_KEY_TO_FIELD);
  const { fieldErrors, clearFieldError } = report;

  const { data: typeItems = [], isLoading: typeLoading } = useInvoiceTypesQuery();
  const { data: statusItems = [], isLoading: statusLoading } = useInvoiceStatusesQuery();
  const { data: maturityItems = [], isLoading: maturityLoading } = useMaturityCodesNoCantsQuery();
  const { data: submissionStatusItems = [], isLoading: submissionStatusLoading } = useSubmissionStatusesQuery();

  const [reportingYearMonth, setReportingYearMonth] = React.useState<Date | null>(null);
  const [dateFrom, setDateFrom] = React.useState<Date | null>(null);
  const [dateTo, setDateTo] = React.useState<Date | null>(null);
  const [timeFrame, setTimeFrame] = React.useState('');
  const [sellerClient, setSellerClient] = React.useState<ClientLocationResponse | null>(null);
  const [sellerNumber, setSellerNumber] = React.useState('');
  const [buyerClient, setBuyerClient] = React.useState<ClientLocationResponse | null>(null);
  const [buyerNumber, setBuyerNumber] = React.useState('');
  const [selectedInvoiceTypes, setSelectedInvoiceTypes] = React.useState<LookupItemResponse[]>([]);
  const [selectedInvoiceStatuses, setSelectedInvoiceStatuses] = React.useState<LookupItemResponse[]>([]);
  const [selectedMaturities, setSelectedMaturities] = React.useState<LookupItemResponse[]>([]);
  const [showReplacesAdjusts, setShowReplacesAdjusts] = React.useState(false);
  const [selectedSubmissionStatuses, setSelectedSubmissionStatuses] = React.useState<LookupItemResponse[]>([]);
  const [submissionNumber, setSubmissionNumber] = React.useState('');
  const [submissionYearMonth, setSubmissionYearMonth] = React.useState<Date | null>(null);
  // Incrementing this forces all DateInputs to remount (clears flatpickr) on Clear all.
  const [dateKey, setDateKey] = React.useState(0);

  useEndDateAutoFill({
    startDate: dateFrom,
    timeFrame,
    setEndDate: setDateTo,
    clearEndDateError: () => clearFieldError('endDate'),
  });

  const handleSellerSelect = (client: ClientLocationResponse | null) => {
    setSellerClient(client);
    setSellerNumber(client?.clientNumber ?? '');
  };

  const handleBuyerSelect = (client: ClientLocationResponse | null) => {
    setBuyerClient(client);
    setBuyerNumber(client?.clientNumber ?? '');
  };

  const buildRequest = (reportFormat: ReportFormat) => ({
    reportFormat,
    ...(reportingYearMonth && {
      year: reportingYearMonth.getFullYear(),
      month: reportingYearMonth.getMonth() + 1,
    }),
    ...(dateFrom && { dateFrom: formatDate(dateFrom) }),
    ...(dateTo && { dateTo: formatDate(dateTo) }),
    ...(timeFrame && { timeFrame }),
    ...(sellerNumber.trim() && { sellerClientNumber: sellerNumber.trim() }),
    ...(sellerClient?.clientName && { sellerClientName: sellerClient.clientName }),
    ...(sellerClient?.clientLocnCode && { sellerLocCode: sellerClient.clientLocnCode }),
    ...(buyerNumber.trim() && { buyerClientNumber: buyerNumber.trim() }),
    ...(buyerClient?.clientName && { buyerClientName: buyerClient.clientName }),
    ...(buyerClient?.clientLocnCode && { buyerLocCode: buyerClient.clientLocnCode }),
    ...(selectedInvoiceTypes.length > 0 && { invoiceType: selectedInvoiceTypes.map((i) => i.code).join(',') }),
    ...(selectedInvoiceStatuses.length > 0 && { invoiceStatus: selectedInvoiceStatuses.map((i) => i.code).join(',') }),
    ...(selectedMaturities.length > 0 && { maturityCodes: selectedMaturities.map((m) => m.code).join(',') }),
    showReplacesAdjusts,
    ...(selectedSubmissionStatuses.length > 0 && {
      submissionStatus: selectedSubmissionStatuses.map((s) => s.code).join(','),
    }),
    ...(submissionNumber.trim() && { submissionNumber: submissionNumber.trim() }),
    ...(submissionYearMonth && { submissionYearMonth: formatYearMonth(submissionYearMonth) }),
  });

  const handleGenerate = () =>
    report.generate(
      validateR07({
        reportingYearMonth,
        dateFrom,
        dateTo,
        sellerNumber,
        buyerNumber,
        submissionNumber,
        timeFrame,
      }),
      buildRequest,
    );

  const handleClear = () => {
    setReportingYearMonth(null);
    setDateFrom(null);
    setDateTo(null);
    setTimeFrame('');
    setSellerClient(null);
    setSellerNumber('');
    setBuyerClient(null);
    setBuyerNumber('');
    setSelectedInvoiceTypes([]);
    setSelectedInvoiceStatuses([]);
    setSelectedMaturities([]);
    setShowReplacesAdjusts(false);
    setSelectedSubmissionStatuses([]);
    setSubmissionNumber('');
    setSubmissionYearMonth(null);
    report.reset();
    setDateKey((prev) => prev + 1);
  };

  return (
    <ReportPageLayout
      title="R07 - Reconciliation report"
      subtitle="Compare each invoice's original and new volume and amount after replacing or adjusting invoices."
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
              // Editing the end date breaks its link to the time frame.
              if (timeFrame) setTimeFrame('');
            }}
          />
          <SingleSelect
            id="time-frame"
            titleText={<RequiredLabel>Time frame (in months)</RequiredLabel>}
            label=""
            items={TIME_FRAME_ITEMS}
            selectedItem={TIME_FRAME_ITEMS.find((i) => i.id === timeFrame) ?? null}
            itemToString={itemToString}
            onChange={({ selectedItem }) => setTimeFrame(selectedItem?.id ?? '')}
          />
          <DateInput
            key={`reporting-year-month-${dateKey}`}
            id="reporting-year-month"
            labelText={<RequiredLabel>Reporting year / month</RequiredLabel>}
            dateFormat="Y-m"
            onChange={(dates) => setReportingYearMonth(dates[0] ?? null)}
          />
          <DateInput
            key={`submission-year-month-${dateKey}`}
            id="submission-year-month"
            labelText={<RequiredLabel>Submission year / month</RequiredLabel>}
            dateFormat="Y-m"
            onChange={(dates) => setSubmissionYearMonth(dates[0] ?? null)}
          />
          <TextInput
            id="submission-number"
            labelText={<RequiredLabel>Submission number</RequiredLabel>}
            value={submissionNumber}
            maxLength={10}
            invalid={!!fieldErrors.submissionNumber}
            invalidText={fieldErrors.submissionNumber}
            onChange={(e) => {
              setSubmissionNumber(e.target.value);
              clearFieldError('submissionNumber');
            }}
          />
          <ClientAutocomplete
            id="seller-client"
            titleText="Seller name"
            selectedClient={sellerClient}
            onSelect={handleSellerSelect}
          />
          <ClientNumberAutocomplete
            id="seller-number"
            titleText="Seller number"
            selectedClient={sellerClient}
            onSelect={handleSellerSelect}
          />
          <TaggedMultiSelect
            id="submission-status"
            titleText={<RequiredLabel>Submission status</RequiredLabel>}
            placeholder="Search and select..."
            items={submissionStatusItems}
            selectedItems={selectedSubmissionStatuses}
            disabled={submissionStatusLoading}
            itemToString={lookupItemToString}
            itemToKey={(s) => s.code}
            onChange={({ selectedItems }) => setSelectedSubmissionStatuses(selectedItems ?? [])}
          />
          <ClientAutocomplete
            id="buyer-client"
            titleText="Buyer name"
            selectedClient={buyerClient}
            onSelect={handleBuyerSelect}
          />
          <ClientNumberAutocomplete
            id="buyer-number"
            titleText="Buyer number"
            selectedClient={buyerClient}
            onSelect={handleBuyerSelect}
          />
          <TaggedMultiSelect
            id="invoice-status"
            titleText="Invoice status"
            placeholder="Search and select..."
            items={statusItems}
            selectedItems={selectedInvoiceStatuses}
            disabled={statusLoading}
            itemToString={lookupDescriptionToString}
            itemToKey={(i) => i.code}
            onChange={({ selectedItems }) => setSelectedInvoiceStatuses(selectedItems ?? [])}
          />
          <TaggedMultiSelect
            id="invoice-type"
            titleText="Invoice type"
            placeholder="Search and select..."
            items={typeItems}
            selectedItems={selectedInvoiceTypes}
            disabled={typeLoading}
            itemToString={lookupDescriptionToString}
            itemToKey={(i) => i.code}
            onChange={({ selectedItems }) => setSelectedInvoiceTypes(selectedItems ?? [])}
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
          <Checkbox
            className="report-page__checkbox"
            id="replaces-adjust"
            labelText="Replaces / Adjust"
            checked={showReplacesAdjusts}
            onChange={(_e, { checked }) => setShowReplacesAdjusts(checked)}
          />
        </>
      }
    />
  );
}
