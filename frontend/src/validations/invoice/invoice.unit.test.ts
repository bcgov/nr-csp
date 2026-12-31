import { describe, expect, it } from 'vitest';

import {
  computeLineAmount,
  validate,
  validateLineItem,
  type InvoiceFieldValues,
  type LineItemFieldValues,
} from './invoice';

const validInvoice = (): InvoiceFieldValues => ({
  invNumber: 'INV-100',
  invDate: '2026-05-19',
  invType: 'SAL',
  fobCode: 'V',
  submittedBy: 'Seller',
  submittingClientNumber: '00000123',
  submitterLocation: '00',
  otherParty: '00000456',
  otherClientLocation: '',
  maturity: 'O',
  hasSourceDocument: true,
  clientPrimarySortCode: '',
  reviewerComment: '',
  submitterComment: '',
});

const validLineItem = (): LineItemFieldValues => ({
  secondSort: 'SORT01',
  species: 'FIR',
  grade: '1',
  pieces: '10',
  volume: '25.5',
  price: '100',
  invType: 'SAL',
});

const keys = (result: { errors: { messageKey: string }[] }) => result.errors.map((e) => e.messageKey);

describe('validate (invoice fields)', () => {
  it('passes for a fully valid invoice', () => {
    const result = validate(validInvoice());
    expect(result.hasErrors()).toBe(false);
    expect(result.messages).toEqual([]);
  });

  it.each([
    { field: 'invNumber', value: '  ', key: 'invoice.client.invnumber.required.error' },
    { field: 'invNumber', value: 'INV\t100', key: 'invoice.client.invnumber.pattern.error' },
    { field: 'invNumber', value: 'INV\\100', key: 'invoice.client.invnumber.pattern.error' },
    { field: 'fobCode', value: ' ', key: 'invoice.client.fob.required.error' },
    { field: 'fobCode', value: 'A'.repeat(121), key: 'invoice.client.fob.maxlength.error' },
    { field: 'invNumber', value: 'INV-1234567890AB', key: 'invoice.client.invnumber.maxlength.error' },
    { field: 'invDate', value: '', key: 'invoice.client.invdate.required.error' },
    { field: 'invDate', value: '2026-13-45', key: 'invoice.client.invdate.pattern.error' },
    { field: 'invType', value: '', key: 'invoice.client.invtype.required.error' },
    { field: 'invType', value: 'sal1', key: 'invoice.client.invtype.pattern.error' },
    { field: 'submittedBy', value: '', key: 'invoice.client.submittedby.required.error' },
    { field: 'submittedBy', value: 'Broker', key: 'invoice.client.submittedby.pattern.error' },
    { field: 'submittingClientNumber', value: '', key: 'invoice.client.submittingclient.required.error' },
    { field: 'submitterLocation', value: '', key: 'invoice.client.submitterlocation.required.error' },
    { field: 'submitterLocation', value: '7', key: 'invoice.client.submitterlocation.pattern.error' },
    { field: 'otherParty', value: '', key: 'invoice.client.otherparty.required.error' },
    { field: 'otherClientLocation', value: 'AB', key: 'invoice.client.otherlocation.pattern.error' },
    { field: 'maturity', value: '', key: 'invoice.client.maturity.required.error' },
    { field: 'hasSourceDocument', value: false, key: 'invoice.client.sourcedocument.required.error' },
    {
      field: 'clientPrimarySortCode',
      value: 'A'.repeat(101),
      key: 'invoice.client.clientprimarysortcode.maxlength.error',
    },
    { field: 'reviewerComment', value: 'A'.repeat(4001), key: 'invoice.client.reviewercomment.maxlength.error' },
    { field: 'submitterComment', value: 'A'.repeat(4001), key: 'invoice.client.submittercomment.maxlength.error' },
  ])('flags $key when $field is "$value"', ({ field, value, key }) => {
    const result = validate({ ...validInvoice(), [field]: value });
    expect(keys(result)).toContain(key);
  });

  // Legacy accepted these, and so does the CSP schema.
  it.each(['INV/42', 'INV 42', 'A.B#1'])('accepts the legacy invoice number "%s"', (invNumber) => {
    expect(validate({ ...validInvoice(), invNumber }).hasErrors()).toBe(false);
  });

  it('accepts a free-text FOB location', () => {
    expect(validate({ ...validInvoice(), fobCode: 'TEST LANDING' }).hasErrors()).toBe(false);
  });

  it('accepts an empty optional other-client location', () => {
    const result = validate({ ...validInvoice(), otherClientLocation: '' });
    expect(result.hasErrors()).toBe(false);
  });

  it('accepts a two-digit other-client location', () => {
    const result = validate({ ...validInvoice(), otherClientLocation: '01' });
    expect(result.hasErrors()).toBe(false);
  });
});

describe('validateLineItem', () => {
  it('passes for valid numeric inputs', () => {
    const result = validateLineItem(validLineItem());
    expect(result.hasErrors()).toBe(false);
    expect(result.messages).toEqual([]);
  });

  it('needs the sort code, species, grade and pieces, but not the volume or price', () => {
    const result = validateLineItem({
      secondSort: '',
      species: '',
      grade: '',
      pieces: '',
      volume: ' ',
      price: '',
      invType: 'SAL',
    });
    expect(keys(result)).toEqual([
      'invoice.client.secondarysort.required.error',
      'invoice.client.species.required.error',
      'invoice.client.grade.required.error',
      'invoice.client.pieces.required.error',
    ]);
  });

  it.each([
    { field: 'pieces', value: '1.5', key: 'invoice.client.pieces.integer.error' },
    { field: 'pieces', value: 'ten', key: 'invoice.client.pieces.integer.error' },
    { field: 'pieces', value: '0', key: 'invoice.client.pieces.positive.error' },
    { field: 'pieces', value: '-2', key: 'invoice.client.pieces.positive.error' },
    { field: 'volume', value: 'abc', key: 'invoice.client.volume.numeric.error' },
    { field: 'volume', value: '-1', key: 'invoice.client.volume.negative.error' },
    { field: 'price', value: 'abc', key: 'invoice.client.price.numeric.error' },
    { field: 'price', value: '-1', key: 'invoice.client.price.negative.error' },
  ])('flags $key when $field is "$value"', ({ field, value, key }) => {
    const result = validateLineItem({ ...validLineItem(), [field]: value });
    expect(keys(result)).toContain(key);
  });

  it('skips the sign rules for adjustment invoices but keeps the numeric rules', () => {
    const result = validateLineItem({ ...validLineItem(), pieces: '-2', volume: '-1', price: '-1', invType: 'ADJ' });
    expect(result.hasErrors()).toBe(false);

    const stillNumeric = validateLineItem({
      ...validLineItem(),
      pieces: '1.5',
      volume: 'abc',
      price: 'abc',
      invType: 'ADJ',
    });
    expect(keys(stillNumeric)).toEqual([
      'invoice.client.pieces.integer.error',
      'invoice.client.volume.numeric.error',
      'invoice.client.price.numeric.error',
    ]);
  });
});

describe('computeLineAmount', () => {
  it('multiplies volume by price and rounds to 2dp', () => {
    expect(computeLineAmount(6.25, 25, 'SAL')).toBe(156.25);
    expect(computeLineAmount(3, 3.333, 'SAL')).toBe(10);
  });

  // Adjustment invoices are the only type allowed negative volume/price, and the
  // amount must stay negative rather than multiplying out to a positive. Mirrors
  // the backend LineAmount.compute and legacy Utils.bigDecimalMultiplicationForAdj.
  it.each([
    { volume: 5, price: 5, expected: 25 },
    { volume: -5, price: 5, expected: -25 },
    { volume: 5, price: -5, expected: -25 },
    { volume: -5, price: -5, expected: -25 },
  ])('ADJ: volume $volume x price $price is $expected', ({ volume, price, expected }) => {
    expect(computeLineAmount(volume, price, 'ADJ')).toBe(expected);
  });

  it('does not apply the adjustment sign rule to other invoice types', () => {
    expect(computeLineAmount(-5, -5, 'SAL')).toBe(25);
    expect(computeLineAmount(-5, -5, 'PUR')).toBe(25);
  });
});
