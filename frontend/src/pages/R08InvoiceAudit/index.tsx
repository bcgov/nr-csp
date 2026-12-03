import { TextInput } from '@carbon/react';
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
} from '@/services/lookup.service';
import { useR08ReportMutation } from '@/services/r08.service';
import { TIME_FRAME_ITEMS, formatDate, formatYearMonth, itemToString, lookupDescriptionToString } from '@/utils/report';
import { validateR08 } from '@/validations/reports/r08';

import { MESSAGE_KEY_TO_FIELD } from './messageKeyMap';

export function R08InvoiceAuditPage() {
  const report = useReportGeneration(useR08ReportMutation(), MESSAGE_KEY_TO_FIELD);
  const { fieldErrors, clearFieldError } = report;

  const { data: typeItems = [], isLoading: typeLoading } = useInvoiceTypesQuery();
  const { data: statusItems = [], isLoading: statusLoading } = useInvoiceStatusesQuery();
  const { data: maturityItems = [], isLoading: maturityLoading } = useMaturityCodesNoCantsQuery();

  const [dateFrom, setDateFrom] = React.useState<Date | null>(null);
  const [dateTo, setDateTo] = React.useState<Date | null>(null);
  const [timeFrame, setTimeFrame] = React.useState('');
  const [selectedInvoiceTypes, setSelectedInvoiceTypes] = React.useState<LookupItemResponse[]>([]);
  const [selectedInvoiceStatuses, setSelectedInvoiceStatuses] = React.useState<LookupItemResponse[]>([]);
  const [selectedMaturities, setSelectedMaturities] = React.useState<LookupItemResponse[]>([]);
  const [submissionNumber, setSubmissionNumber] = React.useState('');
  const [submissionYearMonth, setSubmissionYearMonth] = React.useState<Date | null>(null);
  const [sellerClient, setSellerClient] = React.useState<ClientLocationResponse | null>(null);
  const [sellerNumber, setSellerNumber] = React.useState('');
  const [buyerClient, setBuyerClient] = React.useState<ClientLocationResponse | null>(null);
  const [buyerNumber, setBuyerNumber] = React.useState('');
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
    ...(dateFrom && { dateFrom: formatDate(dateFrom) }),
    ...(dateTo && { dateTo: formatDate(dateTo) }),
    ...(timeFrame && { timeFrame }),
    ...(selectedInvoiceTypes.length > 0 && { invoiceType: selectedInvoiceTypes.map((i) => i.code).join(',') }),
    ...(selectedInvoiceStatuses.length > 0 && { invoiceStatus: selectedInvoiceStatuses.map((i) => i.code).join(',') }),
    ...(selectedMaturities.length > 0 && { maturityCodes: selectedMaturities.map((m) => m.code).join(',') }),
    ...(submissionNumber.trim() && { submissionNumber: submissionNumber.trim() }),
    ...(submissionYearMonth && { submissionYearMonth: formatYearMonth(submissionYearMonth) }),
    ...(sellerNumber.trim() && { sellerClientNumber: sellerNumber.trim() }),
    ...(sellerClient?.clientName && { sellerClientName: sellerClient.clientName }),
    ...(sellerClient?.clientLocnCode && { sellerLocCode: sellerClient.clientLocnCode }),
    ...(buyerNumber.trim() && { buyerClientNumber: buyerNumber.trim() }),
    ...(buyerClient?.clientName && { buyerClientName: buyerClient.clientName }),
    ...(buyerClient?.clientLocnCode && { buyerLocCode: buyerClient.clientLocnCode }),
  });

  const handleGenerate = () =>
    report.generate(validateR08({ dateFrom, dateTo, submissionNumber, submissionYearMonth, timeFrame }), buildRequest);

  const handleClear = () => {
    setDateFrom(null);
    setDateTo(null);
    setTimeFrame('');
    setSelectedInvoiceTypes([]);
    setSelectedInvoiceStatuses([]);
    setSelectedMaturities([]);
    setSubmissionNumber('');
    setSubmissionYearMonth(null);
    setSellerClient(null);
    setSellerNumber('');
    setBuyerClient(null);
    setBuyerNumber('');
    report.reset();
    setDateKey((prev) => prev + 1);
  };

  return (
    <ReportPageLayout
      title="R08 - Invoice audit report"
      subtitle="List invoices by maturity and type with totals per submission, to check against control totals."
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
          <DateInput
            key={`submission-year-month-${dateKey}`}
            id="submission-year-month"
            labelText={<RequiredLabel>Submission year / month</RequiredLabel>}
            dateFormat="Y-m"
            onChange={(dates) => setSubmissionYearMonth(dates[0] ?? null)}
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
        </>
      }
    />
  );
}
