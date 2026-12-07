import type { LineItemResponse } from '@/services/invoice.service';
import type { LookupItemResponse } from '@/services/lookup.service';

export type GroupRow = {
  id: string;
  groupNumber: number;
  secondarySort: string;
  description: string;
  species: string;
  totalPieces: number;
  totalVolume: number;
  totalAmount: number;
  priceConversion: string;
  lineItems: LineItemResponse[];
};

// Group flat line items by (species + secondSort + EXACT price) and compute
// group totals. Pure function — used both for the loaded invoice's lines and
// for any lines added/removed during the edit session.
//
// Two line items end up in DIFFERENT groups when any of these three differ:
//   • species
//   • secondSort
//   • price (exact — $312.42 and $312.45 are separate groups)
//
// Resulting groups are ordered by species → secondSort → price.
export function groupLineItems(lines: LineItemResponse[], sortCodeItems: LookupItemResponse[] = []): GroupRow[] {
  const sortDescriptionByCode = new Map(sortCodeItems.map((s) => [s.code, s.description]));
  const groups = new Map<string, LineItemResponse[]>();
  lines.forEach((line) => {
    const priceKey = String(Number(line.price ?? 0));
    const key = `${line.species ?? ''}::${line.secondSort ?? ''}::${priceKey}`;
    const existing = groups.get(key) ?? [];
    existing.push(line);
    groups.set(key, existing);
  });

  const sortedEntries = Array.from(groups.entries()).sort(([keyA], [keyB]) => {
    const [speciesA, sortA, priceA] = keyA.split('::');
    const [speciesB, sortB, priceB] = keyB.split('::');
    const speciesCmp = speciesA.localeCompare(speciesB, undefined, { sensitivity: 'base' });
    if (speciesCmp !== 0) return speciesCmp;
    const sortCmp = sortA.localeCompare(sortB, undefined, { sensitivity: 'base' });
    if (sortCmp !== 0) return sortCmp;
    return Number(priceA) - Number(priceB);
  });

  return sortedEntries.map(([key, lineItems], i) => {
    const [species, secondSort] = key.split('::');
    // Resolve the secondary sort code to its description from the sort-code
    // lookup; fall back to the raw code when it isn't found (e.g. an empty
    // lookup during local-only "added" lines before save).
    const secondSortDescription = sortDescriptionByCode.get(secondSort) ?? secondSort;
    return {
      id: `g-${i + 1}-${key}`,
      groupNumber: i + 1,
      secondarySort: secondSort,
      description: secondSortDescription,
      species,
      totalPieces: lineItems.reduce((s, l) => s + (l.numOfPieces ?? 0), 0),
      totalVolume: lineItems.reduce((s, l) => s + Number(l.volume ?? 0), 0),
      totalAmount: lineItems.reduce((s, l) => s + Number(l.amount ?? 0), 0),
      priceConversion: lineItems.some((l) => l.convertedPrice != null) ? 'Y' : 'N',
      lineItems,
    };
  });
}

/** A line's on-screen position, as messages and row actions name it: "Group 2 Line 3". */
export const lineLabel = (groupNumber: number, lineIndex: number): string =>
  `Group ${groupNumber} Line ${lineIndex + 1}`;

// "Group <g> Line <l> - <message>", where l is the line's 1-based position
// within its group. A "New"/unresolvable id drops the reference entirely
// (just the message is kept).
const LINE_LABEL_RE = / ?Line #(\d+|New)\b/;

export const buildLineLabelMap = (groups: GroupRow[]): Map<number, string> => {
  const map = new Map<number, string>();
  groups.forEach((group) => {
    group.lineItems.forEach((line, idx) => {
      if (line.lineItemID != null) {
        map.set(line.lineItemID, lineLabel(group.groupNumber, idx));
      }
    });
  });
  return map;
};

export const rewriteLineLabel = (text: string, labelMap: Map<number, string>): string => {
  if (!text) return text;
  let prefix = '';
  const body = text.replace(LINE_LABEL_RE, (_full, token: string) => {
    if (token !== 'New') {
      const friendly = labelMap.get(Number(token));
      if (friendly) prefix = `${friendly} - `;
    }
    return ''; // strip the trailing label from the body
  });
  const tidied = body
    .replace(/\s{2,}/g, ' ')
    .trim()
    .replace(/\s\.$/, '.');
  return prefix + tidied;
};
