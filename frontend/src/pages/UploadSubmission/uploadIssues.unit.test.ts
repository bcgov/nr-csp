import { describe, expect, it } from 'vitest';

import { duplicateInvoiceIssues } from './uploadIssues';

import type { Upload } from './submissionUpload';

type Invoice = [number: string | null, type?: string];

let nextId = 0;
const upload = (label: string, invoices: Invoice[], client = '00000001'): Upload =>
  ({
    id: ++nextId,
    label,
    fields: { submissionClientNumber: client },
    submission: {
      submissionClientNumber: client,
      sourceLines: Object.fromEntries(invoices.map((_, i) => [`${i + 1}/invoiceNumber`, 10 * (i + 1)])),
      invoices: invoices.map(([invoiceNumber, invoiceType = 'SAL'], i) => ({
        index: i + 1,
        invoiceNumber,
        invoiceType,
      })),
    },
  }) as unknown as Upload;

describe('duplicateInvoiceIssues', () => {
  it('warns on each later file that repeats an invoice, naming the first file and the XML line', () => {
    const issues = duplicateInvoiceIssues([
      upload('october.xml', [['EX-1'], ['EX-2']]),
      upload('october (1).xml', [['EX-9'], ['ex-2 ']]),
      upload('batch.zip / again.xml', [['EX-2']]),
    ]);

    expect(issues).toEqual([
      {
        file: 'october (1).xml',
        severity: 'Warning',
        context: 'Invoice ex-2',
        location: 'line 20',
        detail: 'This invoice is also in october.xml. Check that you are not submitting it twice.',
      },
      {
        file: 'batch.zip / again.xml',
        severity: 'Warning',
        context: 'Invoice EX-2',
        location: 'line 10',
        detail: 'This invoice is also in october.xml. Check that you are not submitting it twice.',
      },
    ]);
  });

  it.each([
    ['another client', [upload('a.xml', [['EX-1']]), upload('b.xml', [['EX-1']], '00000002')]],
    ['another invoice type', [upload('a.xml', [['EX-1', 'SAL']]), upload('b.xml', [['EX-1', 'ADJ']])]],
    ['the same file', [upload('a.xml', [['EX-1'], ['EX-1']])]],
    ['no invoice number', [upload('a.xml', [[null]]), upload('b.xml', [[null]])]],
  ])('does not warn for %s', (_case, uploads) => {
    expect(duplicateInvoiceIssues(uploads)).toEqual([]);
  });
});
