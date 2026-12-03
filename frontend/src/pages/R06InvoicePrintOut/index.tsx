import { Add } from '@carbon/icons-react';
import { Button, TextInput } from '@carbon/react';
import React, { useState } from 'react';

import ClientAutocomplete, { type ClientLocationResponse } from '@/components/Form/ClientAutocomplete';
import ClientNumberAutocomplete from '@/components/Form/ClientNumberAutocomplete';
import DateInput from '@/components/Form/DateInput';
import RequiredLabel from '@/components/Form/RequiredLabel';
import SingleSelect from '@/components/Form/SingleSelect';
import TaggedMultiSelect from '@/components/Form/TaggedMultiSelect';
import ReportPageLayout from '@/components/Layout/ReportPageLayout';
import { type ReportFormat, useReportGeneration } from '@/hooks/useReportGeneration';
import {
  type LookupItemResponse,
  useInvoiceStatusesQuery,
  useInvoiceTypesQuery,
  useMaturityCodesWithCantsQuery,
} from '@/services/lookup.service';
import { useR06ReportMutation } from '@/services/r06.service';
import { formatDate, lookupDescriptionToString } from '@/utils/report';
import { validateR06 } from '@/validations/reports/r06';

import { MESSAGE_KEY_TO_FIELD } from './messageKeyMap';

type InvoiceRange = { id: string; from: string; to: string };

function buildInvoiceList(ranges: InvoiceRange[]): string {
  const tokens: string[] = [];
  for (const r of ranges) {
    const from = r.from.trim();
    const to = r.to.trim();
    if (!from && !to) continue;
    if (!from) tokens.push(to, to);
    else if (!to) tokens.push(from, from);
    else tokens.push(from, to);
  }
  return tokens.join(',');
}

export function R06InvoicePrintOutPage() {
  const report = useReportGeneration(useR06ReportMutation(), MESSAGE_KEY_TO_FIELD);
  const { fieldErrors, clearFieldError } = report;

  const { data: maturityItems = [], isLoading: maturityLoading } = useMaturityCodesWithCantsQuery();
  const { data: statusItems = [], isLoading: statusLoading } = useInvoiceStatusesQuery();
  const { data: typeItems = [], isLoading: typeLoading } = useInvoiceTypesQuery();

  const [dateFrom, setDateFrom] = useState<Date | null>(null);
  const [dateTo, setDateTo] = useState<Date | null>(null);
  const [selectedMaturities, setSelectedMaturities] = useState<LookupItemResponse[]>([]);
  const [sellerClient, setSellerClient] = useState<ClientLocationResponse | null>(null);
  const [buyerClient, setBuyerClient] = useState<ClientLocationResponse | null>(null);
  const [sellerNumber, setSellerNumber] = useState('');
  const [buyerNumber, setBuyerNumber] = useState('');
  const [sellerTypedName, setSellerTypedName] = useState('');
  const [buyerTypedName, setBuyerTypedName] = useState('');
  const [submissionId, setSubmissionId] = useState('');
  const [selectedInvoiceStatus, setSelectedInvoiceStatus] = useState<LookupItemResponse | null>(null);
  const [selectedInvoiceType, setSelectedInvoiceType] = useState<LookupItemResponse | null>(null);
  const [invoiceRanges, setInvoiceRanges] = useState<InvoiceRange[]>([{ id: crypto.randomUUID(), from: '', to: '' }]);
  // Incrementing this forces all DateInputs to remount (clears flatpickr) on Clear all.
  const [dateKey, setDateKey] = useState(0);

  // The typed name has to be re-synced on clear as well as on select. Clearing the
  // ComboBox nulls `sellerClient`, which flips ClientAutocomplete's `key` and unmounts
  // the old ComboBox before its own `onInputChange('')` effect can flush — so the
  // typed name never hears about the clear and the "select a valid client" validation
  // fires against a name the user already deleted.
  const handleSellerSelect = (client: ClientLocationResponse | null) => {
    setSellerClient(client);
    setSellerNumber(client?.clientNumber ?? '');
    setSellerTypedName(client?.clientName ?? '');
  };

  const handleBuyerSelect = (client: ClientLocationResponse | null) => {
    setBuyerClient(client);
    setBuyerNumber(client?.clientNumber ?? '');
    setBuyerTypedName(client?.clientName ?? '');
  };

  const handleAddRange = () => {
    setInvoiceRanges((prev) => [...prev, { id: crypto.randomUUID(), from: '', to: '' }]);
  };

  const handleRangeChange = (id: string, field: 'from' | 'to', value: string) => {
    const upper = value.toUpperCase();
    setInvoiceRanges((prev) => prev.map((r) => (r.id === id ? { ...r, [field]: upper } : r)));
  };

  const buildRequest = (reportFormat: ReportFormat) => {
    const invoiceNumbers = buildInvoiceList(invoiceRanges);
    return {
      reportFormat,
      ...(dateFrom && { dateFrom: formatDate(dateFrom) }),
      ...(dateTo && { dateTo: formatDate(dateTo) }),
      ...(sellerNumber.trim() && { sellerClientNumber: sellerNumber.trim() }),
      ...(sellerClient?.clientLocnCode && { sellerLocCode: sellerClient.clientLocnCode }),
      ...(buyerNumber.trim() && { buyerClientNumber: buyerNumber.trim() }),
      ...(buyerClient?.clientLocnCode && { buyerLocCode: buyerClient.clientLocnCode }),
      ...(submissionId.trim() && { submissionId: Number(submissionId.trim()) }),
      ...(selectedMaturities.length > 0 && { maturityCodes: selectedMaturities.map((m) => m.code).join(',') }),
      ...(selectedInvoiceStatus && { logSaleEntryStatusCode: selectedInvoiceStatus.code }),
      ...(selectedInvoiceType && { cspInvoiceTypeCode: selectedInvoiceType.code }),
      ...(invoiceNumbers && { invoiceNumbers }),
    };
  };

  const handleGenerate = () => {
    const hasInvoiceNumbers = invoiceRanges.some((r) => r.from.trim() || r.to.trim());
    const validation = validateR06({
      dateFrom,
      dateTo,
      hasInvoiceNumbers,
      submissionId,
      sellerName: sellerTypedName,
      sellerNumber,
      buyerName: buyerTypedName,
      buyerNumber,
    });
    report.generate(validation, buildRequest);
  };

  const handleClear = () => {
    setDateFrom(null);
    setDateTo(null);
    setSelectedMaturities([]);
    setSellerClient(null);
    setBuyerClient(null);
    setSellerNumber('');
    setBuyerNumber('');
    setSellerTypedName('');
    setBuyerTypedName('');
    setSubmissionId('');
    setSelectedInvoiceStatus(null);
    setSelectedInvoiceType(null);
    setInvoiceRanges([{ id: crypto.randomUUID(), from: '', to: '' }]);
    report.reset();
    setDateKey((prev) => prev + 1);
  };

  return (
    <ReportPageLayout
      title="R06 - Invoice print out report"
      subtitle="Print complete invoices, with their groups and line items, for a date range or for invoice numbers."
      report={report}
      onGenerate={handleGenerate}
      onClear={handleClear}
      fields={
        <>
          <DateInput
            key={`start-date-${dateKey}`}
            id="start-date"
            labelText={<RequiredLabel>Start date (report range)</RequiredLabel>}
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
            labelText={<RequiredLabel>End date (report range)</RequiredLabel>}
            invalid={!!fieldErrors.endDate}
            invalidText={fieldErrors.endDate}
            onChange={(dates) => {
              setDateTo(dates[0] ?? null);
              clearFieldError('endDate');
            }}
          />
          <div className="report-page__group" role="group" aria-labelledby="invoice-ranges-label">
            <p id="invoice-ranges-label" className="report-page__group-label">
              Invoice number ranges
            </p>
            {invoiceRanges.map((range, index) => (
              <React.Fragment key={range.id}>
                <TextInput
                  className="report-page__row-start"
                  id={`from-${range.id}`}
                  labelText="From"
                  value={range.from}
                  maxLength={15}
                  onChange={(e) => handleRangeChange(range.id, 'from', e.target.value)}
                />
                <TextInput
                  id={`to-${range.id}`}
                  labelText="To"
                  value={range.to}
                  maxLength={15}
                  onChange={(e) => handleRangeChange(range.id, 'to', e.target.value)}
                />
                {index === invoiceRanges.length - 1 && (
                  <div>
                    <Button
                      kind="ghost"
                      size="md"
                      renderIcon={Add}
                      disabled={report.isGenerating}
                      onClick={handleAddRange}
                    >
                      Add another range
                    </Button>
                  </div>
                )}
              </React.Fragment>
            ))}
          </div>
          <ClientAutocomplete
            id="seller-client"
            titleText="Seller name"
            selectedClient={sellerClient}
            onSelect={handleSellerSelect}
            onTypedChange={setSellerTypedName}
          />
          <ClientNumberAutocomplete
            id="seller-number"
            titleText="Seller number"
            selectedClient={sellerClient}
            onSelect={handleSellerSelect}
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
            id="buyer-client"
            titleText="Buyer name"
            selectedClient={buyerClient}
            onSelect={handleBuyerSelect}
            onTypedChange={setBuyerTypedName}
          />
          <ClientNumberAutocomplete
            id="buyer-number"
            titleText="Buyer number"
            selectedClient={buyerClient}
            onSelect={handleBuyerSelect}
          />
          <TextInput
            id="submission-number"
            labelText="Submission number"
            value={submissionId}
            maxLength={10}
            invalid={!!fieldErrors.submissionNumber}
            invalidText={fieldErrors.submissionNumber}
            onChange={(e) => {
              setSubmissionId(e.target.value);
              clearFieldError('submissionNumber');
            }}
          />
          <SingleSelect
            id="invoice-status"
            titleText="Invoice status"
            label=""
            items={statusItems}
            selectedItem={selectedInvoiceStatus}
            disabled={statusLoading}
            itemToString={lookupDescriptionToString}
            onChange={({ selectedItem }) => setSelectedInvoiceStatus(selectedItem ?? null)}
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
        </>
      }
    />
  );
}
