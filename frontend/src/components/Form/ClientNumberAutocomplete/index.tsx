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
  invalid?: boolean;
  invalidText?: string;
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

// Location 00 of each client, the only one legacy's report lookups used. A client without one isn't offered.
const locationZeroOnly = (raw: unknown): ClientLocationResponse[] =>
  (raw as ClientLocationResponse[]).filter((row) => row.clientLocnCode === '00');

const ClientNumberAutocomplete = ({
  id,
  titleText,
  disabled,
  size = 'md',
  hideLabel,
  invalid,
  invalidText,
  selectedClient,
  onSelect,
  listEveryLocation = false,
}: Props) => {
  return (
    <AutoCompleteInput<ClientLocationResponse>
      // Remount when the controlled selection changes so Carbon's ComboBox
      // re-seeds its (mount-only) `initialSelectedItem`. The location is part of
      // the selection: another location of the same client must re-seed too.
      // 'empty' covers both the cleared and uncontrolled cases.
      key={selectedClient ? `${selectedClient.clientNumber}|${selectedClient.clientLocnCode}` : 'empty'}
      id={id}
      titleText={titleText}
      disabled={disabled}
      size={size}
      hideLabel={hideLabel}
      invalid={invalid}
      invalidText={invalidText}
      placeholder=""
      onAutoCompleteChange={getClientsByNumber}
      extractItems={listEveryLocation ? undefined : locationZeroOnly}
      itemToString={itemToString}
      renderItem={listEveryLocation ? renderLocationRow : renderClientRow}
      onSelect={(item) => onSelect(item ?? null)}
      initialSelectedItem={selectedClient ?? undefined}
    />
  );
};

export default ClientNumberAutocomplete;
