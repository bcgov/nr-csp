import { DismissibleTag } from '@carbon/react';
import { useRef } from 'react';

import './index.scss';

interface SelectedItemTagsProps<ItemType> {
  items: ItemType[];
  itemToKey: (item: ItemType) => string;
  itemToString: (item: ItemType) => string;
  onRemove: (item: ItemType) => void;
  /** Adds a "Clear all" link after the tags. */
  onClearAll?: () => void;
}

/**
 * A multi-select's chosen items as removable tags, as in LEXIS. Place it right after the field, in the same wrapper.
 * Removing a tag moves focus to the next tag, or to the field once none remain.
 */
const SelectedItemTags = <ItemType,>({
  items,
  itemToKey,
  itemToString,
  onRemove,
  onClearAll,
}: SelectedItemTagsProps<ItemType>) => {
  const tagsRef = useRef<HTMLDivElement>(null);

  if (items.length === 0) return null;

  const moveFocusAfterRemoval = (removedIndex: number) => {
    const wrapper = tagsRef.current?.parentElement;
    requestAnimationFrame(() => {
      const removeButtons = wrapper?.querySelectorAll<HTMLButtonElement>('.selected-item-tags .cds--tag button');
      const nextButton = removeButtons?.[Math.min(removedIndex, removeButtons.length - 1)];
      (nextButton ?? wrapper?.querySelector('input'))?.focus();
    });
  };

  return (
    <div ref={tagsRef} className="selected-item-tags">
      {items.map((item, index) => (
        <DismissibleTag
          key={itemToKey(item)}
          type="gray"
          text={itemToString(item)}
          title={`Remove ${itemToString(item)}`}
          onClose={() => {
            onRemove(item);
            moveFocusAfterRemoval(index);
          }}
        />
      ))}
      {onClearAll && (
        <button
          type="button"
          className="selected-item-tags__clear-all"
          onClick={() => {
            onClearAll();
            moveFocusAfterRemoval(0);
          }}
        >
          Clear all
        </button>
      )}
    </div>
  );
};

export default SelectedItemTags;
