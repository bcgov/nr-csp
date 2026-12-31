import { ComboBox, type ComboBoxProps } from '@carbon/react';
import { useEffect, useRef, useState } from 'react';

import './index.scss';

// The first option when allOptionLabel is set. Choosing it reports a null selection.
const ALL_OPTION = Symbol('all');

type Option<ItemType> = ItemType | typeof ALL_OPTION;

type Props<ItemType> = {
  id: string;
  titleText: React.ReactNode;
  /** Plain text, or objects. An object's code is searched too, even when its label leaves it out. */
  items: ItemType[];
  itemToString?: (item: ItemType) => string;
  selectedItem?: ItemType | null;
  onChange: (data: { selectedItem: ItemType | null }) => void;
  /** Adds a first option with this label that selects no restriction. */
  allOptionLabel?: string;
  placeholder?: string;
  disabled?: boolean;
  readOnly?: boolean;
  invalid?: boolean;
  invalidText?: React.ReactNode;
  className?: string;
};

const codeOf = (item: unknown): string =>
  typeof item === 'object' && item !== null && 'code' in item ? String(item.code) : '';

function renderWithHighlight(text: string, query: string): React.ReactNode {
  const idx = query ? text.toLowerCase().indexOf(query) : -1;
  if (idx === -1) return text;
  return (
    <>
      {text.slice(0, idx)}
      <span className="searchable-select__match">{text.slice(idx, idx + query.length)}</span>
      {text.slice(idx + query.length)}
    </>
  );
}

/** A single-choice dropdown the user can type in to narrow the list, as in LEXIS. */
const SearchableSelect = <ItemType,>({
  id,
  titleText,
  items,
  itemToString = String,
  selectedItem = null,
  onChange,
  allOptionLabel,
  placeholder = allOptionLabel ?? 'Search and select...',
  disabled,
  readOnly,
  invalid,
  invalidText,
  className,
}: Props<ItemType>) => {
  const [inputText, setInputText] = useState('');
  const downshiftActions: NonNullable<ComboBoxProps<Option<ItemType>>['downshiftActions']> = useRef(undefined);

  const options: Option<ItemType>[] = allOptionLabel ? [ALL_OPTION, ...items] : items;
  const selectedOption = selectedItem ?? (allOptionLabel ? ALL_OPTION : null);

  const labelOf = (option: Option<ItemType> | null | undefined): string => {
    if (option === null || option === undefined) return '';
    return option === ALL_OPTION ? (allOptionLabel ?? '') : itemToString(option as ItemType);
  };

  // Opening the menu on a chosen option still lists them all; typing narrows the list.
  const queryFrom = (text: string | null): string => {
    const query = text?.trim().toLowerCase() ?? '';
    return query === labelOf(selectedOption).toLowerCase() ? '' : query;
  };
  const isMatch = (option: Option<ItemType>, query: string): boolean =>
    labelOf(option).toLowerCase().includes(query) || codeOf(option).toLowerCase().includes(query);

  const query = queryFrom(inputText);
  const isTypedInFull = (option: Option<ItemType>): boolean =>
    labelOf(option).toLowerCase() === query || codeOf(option).toLowerCase() === query;
  const matches = query ? options.filter((option) => isMatch(option, query)) : [];
  // Enter takes a name or code typed in full, then the first real option: "L" is grade L, not All.
  const bestMatch = matches.find(isTypedInFull) ?? matches.find((option) => option !== ALL_OPTION) ?? matches[0];
  const bestMatchIndex = matches.indexOf(bestMatch);

  // Carbon highlights a match on the label only, so Enter would drop a match on the code.
  useEffect(() => {
    if (bestMatchIndex !== -1) downshiftActions.current?.setHighlightedIndex(bestMatchIndex);
  }, [inputText, bestMatchIndex]);

  return (
    <ComboBox<Option<ItemType>>
      id={id}
      titleText={titleText}
      placeholder={placeholder}
      items={options}
      selectedItem={selectedOption}
      // Without it Carbon starts out with nothing chosen, so deleting a restored value isn't reported.
      initialSelectedItem={selectedOption ?? undefined}
      onChange={({ selectedItem: option }) => {
        const nextItem = option === ALL_OPTION ? null : ((option as ItemType | null | undefined) ?? null);
        // Carbon also reports a selection the page itself just changed.
        if (nextItem !== selectedItem) onChange({ selectedItem: nextItem });
        // Text that matched nothing was dropped while All was chosen, so show All again.
        else if (option === null && allOptionLabel) downshiftActions.current?.selectItem(ALL_OPTION);
      }}
      onInputChange={setInputText}
      // Typing after a click replaces the chosen value instead of adding to it.
      inputProps={{ onClick: (event) => !query && event.currentTarget.select() }}
      downshiftActions={downshiftActions}
      itemToString={labelOf}
      shouldFilterItem={({ item, inputValue }) => isMatch(item, queryFrom(inputValue))}
      itemToElement={(option) => <span>{renderWithHighlight(labelOf(option), query)}</span>}
      // Carbon links the error text but doesn't mark the input invalid.
      aria-invalid={(invalid && !disabled && !readOnly) || undefined}
      disabled={disabled}
      readOnly={readOnly}
      invalid={invalid}
      invalidText={invalidText}
      className={['searchable-select', selectedOption === ALL_OPTION && 'searchable-select--all', className]
        .filter(Boolean)
        .join(' ')}
    />
  );
};

export default SearchableSelect;
