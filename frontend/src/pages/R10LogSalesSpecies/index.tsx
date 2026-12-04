import React from 'react';

import ClientAutocomplete, { type ClientLocationResponse } from '@/components/Form/ClientAutocomplete';
import DateInput from '@/components/Form/DateInput';
import RequiredLabel from '@/components/Form/RequiredLabel';
import SingleSelect from '@/components/Form/SingleSelect';
import TaggedMultiSelect from '@/components/Form/TaggedMultiSelect';
import ReportPageLayout from '@/components/Layout/ReportPageLayout';
import { useEndDateAutoFill } from '@/hooks/useEndDateAutoFill';
import { type ReportFormat, useReportGeneration } from '@/hooks/useReportGeneration';
import {
  type LookupItemResponse,
  useInvoiceTypesQuery,
  useMaturityCodesWithCantsQuery,
} from '@/services/lookup.service';
import { useR10ReportMutation } from '@/services/r10.service';
import { TIME_FRAME_ITEMS, formatDate, itemToString, lookupDescriptionToString } from '@/utils/report';
import { validateR10 } from '@/validations/reports/r10';

import { MESSAGE_KEY_TO_FIELD } from './messageKeyMap';

export function R10LogSalesSpeciesPage() {
  const report = useReportGeneration(useR10ReportMutation(), MESSAGE_KEY_TO_FIELD);
  const { fieldErrors, clearFieldError } = report;

  const { data: maturityItems = [], isLoading: maturityLoading } = useMaturityCodesWithCantsQuery();
  const { data: typeItems = [], isLoading: typeLoading } = useInvoiceTypesQuery();

  const [dateFrom, setDateFrom] = React.useState<Date | null>(null);
  const [dateTo, setDateTo] = React.useState<Date | null>(null);
  const [timeFrame, setTimeFrame] = React.useState('');
  const [selectedMaturities, setSelectedMaturities] = React.useState<LookupItemResponse[]>([]);
  const [sellerClient, setSellerClient] = React.useState<ClientLocationResponse | null>(null);
  const [buyerClient, setBuyerClient] = React.useState<ClientLocationResponse | null>(null);
  const [sellerTypedName, setSellerTypedName] = React.useState('');
  const [buyerTypedName, setBuyerTypedName] = React.useState('');
  const [selectedInvoiceType, setSelectedInvoiceType] = React.useState<LookupItemResponse | null>(null);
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
    ...(sellerClient && { sellerClientNumber: sellerClient.clientNumber }),
    ...(buyerClient && { buyerClientNumber: buyerClient.clientNumber }),
    ...(selectedInvoiceType && { invoiceTypeCode: selectedInvoiceType.code }),
  });

  // The typed name has to be re-synced on clear as well as on select. Clearing the
  // ComboBox nulls `sellerClient`, which flips ClientAutocomplete's `key` and unmounts
  // the old ComboBox before its own `onInputChange('')` effect can flush — so the
  // typed name never hears about the clear and the "select a valid client" validation
  // fires against a name the user already deleted.
  const handleSellerSelect = (client: ClientLocationResponse | null) => {
    setSellerClient(client);
    setSellerTypedName(client?.clientName ?? '');
  };

  const handleBuyerSelect = (client: ClientLocationResponse | null) => {
    setBuyerClient(client);
    setBuyerTypedName(client?.clientName ?? '');
  };

  const handleGenerate = () =>
    report.generate(
      validateR10({
        dateFrom,
        dateTo,
        timeFrame,
        sellerName: sellerTypedName,
        sellerNumber: sellerClient?.clientNumber ?? '',
        buyerName: buyerTypedName,
        buyerNumber: buyerClient?.clientNumber ?? '',
      }),
      buildRequest,
    );

  const handleClear = () => {
    setDateFrom(null);
    setDateTo(null);
    setTimeFrame('');
    setSelectedMaturities([]);
    setSellerClient(null);
    setBuyerClient(null);
    setSellerTypedName('');
    setBuyerTypedName('');
    setSelectedInvoiceType(null);
    report.reset();
    setDateKey((prev) => prev + 1);
  };

  return (
    <ReportPageLayout
      title="R10 - Log sales species / sort grade report"
      subtitle="Summarize log sales by species, sort and grade: volume, share, pieces, $/m³ and value."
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
          <ClientAutocomplete
            id="seller-client"
            titleText="Seller name"
            selectedClient={sellerClient}
            onSelect={handleSellerSelect}
            onTypedChange={setSellerTypedName}
          />
          <ClientAutocomplete
            id="buyer-client"
            titleText="Buyer name"
            selectedClient={buyerClient}
            onSelect={handleBuyerSelect}
            onTypedChange={setBuyerTypedName}
          />
          <SingleSelect
            id="invoice-type"
            titleText="Invoice type"
            label=""
            items={typeItems}
            selectedItem={selectedInvoiceType}
            disabled={typeLoading}
            itemToString={lookupDescriptionToString}
            onChange={({ selectedItem }) => setSelectedInvoiceType(selectedItem ?? null)}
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
