import { type ReactNode } from 'react';

import AutoCompleteInput from '@/components/Form/AutoCompleteInput';
import ClientLocationOption from '@/components/Form/ClientLocationOption';
import { getClientsByNumber, type ClientLocationResponse } from '@/services/search.service';

export type { ClientLocationResponse };

type Props = {
  id: string;
  titleText: ReactNode;
  disabled?: boolean;
  size?: 'sm' | 'md' | 'lg';
  hideLabel?: boolean;
  /**
   * Controlled selection. When provided (e.g. the Invoice page), the field
   * mirrors this value exactly — selecting sets it via `onSelect`, clearing
   * sets it to null, and external changes (parent hydration, a paired
   * name/number field) re-seed the input via the `key` remount below. Leave
   * undefined to use the field uncontrolled (the report pages).
   */
  selectedClient?: ClientLocationResponse | null;
  onSelect: (client: ClientLocationResponse | null) => void;
  /**
   * List each of the client's locations, for the Invoice page, which saves the location.
   * Otherwise the list has one row per client, at location 00, as legacy's report lookups had.
   */
  listEveryLocation?: boolean;
};

const itemToString = (item: ClientLocationResponse | null | undefined): string => item?.clientNumber ?? '';

const renderClientRow = (item: ClientLocationResponse) => <ClientLocationOption client={item} />;

const renderLocationRow = (item: ClientLocationResponse) => (
  <ClientLocationOption client={item} showClientNameAndNumber={false} />
);

// Keeps location 00 of each client, or its first location when it has no 00.
const oneRowPerClient = (raw: unknown): ClientLocationResponse[] => {
  const rowByClientNumber = new Map<string, ClientLocationResponse>();
  for (const row of raw as ClientLocationResponse[]) {
    const kept = rowByClientNumber.get(row.clientNumber);
    if (!kept || (row.clientLocnCode === '00' && kept.clientLocnCode !== '00')) {
      rowByClientNumber.set(row.clientNumber, row);
    }
  }
  return [...rowByClientNumber.values()];
};

const ClientNumberAutocomplete = ({
  id,
  titleText,
  disabled,
  size = 'lg',
  hideLabel,
  selectedClient,
  onSelect,
  listEveryLocation = false,
}: Props) => {
  return (
    <AutoCompleteInput<ClientLocationResponse>
      // Remount when the controlled selection changes so Carbon's ComboBox
      // re-seeds its (mount-only) `initialSelectedItem`. 'empty' covers both
      // the cleared and uncontrolled cases.
      key={selectedClient?.clientNumber ?? 'empty'}
      id={id}
      titleText={titleText}
      disabled={disabled}
      size={size}
      hideLabel={hideLabel}
      placeholder=""
      onAutoCompleteChange={getClientsByNumber}
      extractItems={listEveryLocation ? undefined : oneRowPerClient}
      itemToString={itemToString}
      renderItem={listEveryLocation ? renderLocationRow : renderClientRow}
      onSelect={(item) => onSelect(item ?? null)}
      initialSelectedItem={selectedClient ?? undefined}
    />
  );
};

export default ClientNumberAutocomplete;
