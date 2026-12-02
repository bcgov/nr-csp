import { describe, expect, it } from 'vitest';

import { validateSubmissionMetadata, type SubmissionMetadataValues } from './submission';

const valid = (): SubmissionMetadataValues => ({
  submissionClientNumber: '00126920',
  submissionClientLocnCode: '00',
  monthComplete: 'N',
  sellerSubmission: 'Y',
  telephone: '2505551234',
});

const keys = (result: ReturnType<typeof validateSubmissionMetadata>): string[] =>
  result.messages.map((m) => m.messageKey);

describe('validateSubmissionMetadata', () => {
  it('produces no errors for well-formed metadata', () => {
    const result = validateSubmissionMetadata(valid());
    expect(result.hasErrors()).toBe(false);
    expect(result.messages).toEqual([]);
  });

  it('accepts lower-case y/n for both flags (case-insensitive pattern)', () => {
    const result = validateSubmissionMetadata({ ...valid(), monthComplete: 'y', sellerSubmission: 'n' });
    expect(result.hasErrors()).toBe(false);
    expect(result.messages).toEqual([]);
  });

  describe('submissionClientNumber (^\\d{8}$)', () => {
    it('required error when blank/whitespace', () => {
      const result = validateSubmissionMetadata({ ...valid(), submissionClientNumber: '   ' });
      expect(keys(result)).toContain('submission.client.clientnumber.required.error');
      expect(keys(result)).not.toContain('submission.client.clientnumber.pattern.error');
    });

    it('pattern error when present but not 8 digits', () => {
      const result = validateSubmissionMetadata({ ...valid(), submissionClientNumber: '123' });
      expect(keys(result)).toContain('submission.client.clientnumber.pattern.error');
    });

    it('no error when a valid 8-digit number', () => {
      const result = validateSubmissionMetadata({ ...valid(), submissionClientNumber: '12345678' });
      expect(keys(result)).not.toContain('submission.client.clientnumber.required.error');
      expect(keys(result)).not.toContain('submission.client.clientnumber.pattern.error');
    });
  });

  describe("a Business BCeID submitter's forest clients", () => {
    it('accepts one of their own clients', () => {
      const result = validateSubmissionMetadata(valid(), ['00000001', '00126920']);
      expect(result.hasErrors()).toBe(false);
    });

    it('refuses any other client, naming the ones they may use', () => {
      const result = validateSubmissionMetadata(valid(), ['00000001', '00000002']);
      expect(keys(result)).toEqual(['submission.client.clientnumber.notauthorized.error']);
      expect(result.messages[0].message).toBe(
        'Submission client number must be one of your forest clients: 00000001, 00000002.',
      );
    });

    it('reports a malformed number as a pattern error first', () => {
      const result = validateSubmissionMetadata({ ...valid(), submissionClientNumber: '123' }, ['00000001']);
      expect(keys(result)).toEqual(['submission.client.clientnumber.pattern.error']);
    });

    it('refuses everything when the submitter holds no client', () => {
      expect(keys(validateSubmissionMetadata(valid(), []))).toEqual([
        'submission.client.clientnumber.notauthorized.error',
      ]);
    });
  });

  describe('submissionClientLocnCode (^\\d{2}$)', () => {
    it('required error when blank/whitespace', () => {
      const result = validateSubmissionMetadata({ ...valid(), submissionClientLocnCode: '' });
      expect(keys(result)).toContain('submission.client.locationcode.required.error');
      expect(keys(result)).not.toContain('submission.client.locationcode.pattern.error');
    });

    it('pattern error when present but not 2 digits', () => {
      const result = validateSubmissionMetadata({ ...valid(), submissionClientLocnCode: '1' });
      expect(keys(result)).toContain('submission.client.locationcode.pattern.error');
    });

    it('no error when a valid 2-digit code', () => {
      const result = validateSubmissionMetadata({ ...valid(), submissionClientLocnCode: '42' });
      expect(keys(result)).not.toContain('submission.client.locationcode.required.error');
      expect(keys(result)).not.toContain('submission.client.locationcode.pattern.error');
    });
  });

  describe('monthComplete (^[YN]$ case-insensitive)', () => {
    it('required error when blank/whitespace', () => {
      const result = validateSubmissionMetadata({ ...valid(), monthComplete: '  ' });
      expect(keys(result)).toContain('submission.client.monthcomplete.required.error');
      expect(keys(result)).not.toContain('submission.client.monthcomplete.pattern.error');
    });

    it('pattern error when present but not Y/N', () => {
      const result = validateSubmissionMetadata({ ...valid(), monthComplete: 'X' });
      expect(keys(result)).toContain('submission.client.monthcomplete.pattern.error');
    });

    it('no error when a valid Y/N value', () => {
      const result = validateSubmissionMetadata({ ...valid(), monthComplete: 'Y' });
      expect(keys(result)).not.toContain('submission.client.monthcomplete.required.error');
      expect(keys(result)).not.toContain('submission.client.monthcomplete.pattern.error');
    });
  });

  describe('sellerSubmission (^[YN]$ case-insensitive)', () => {
    it('required error when blank/whitespace', () => {
      const result = validateSubmissionMetadata({ ...valid(), sellerSubmission: '\t ' });
      expect(keys(result)).toContain('submission.client.sellersubmission.required.error');
      expect(keys(result)).not.toContain('submission.client.sellersubmission.pattern.error');
    });

    it('pattern error when present but not Y/N', () => {
      const result = validateSubmissionMetadata({ ...valid(), sellerSubmission: 'maybe' });
      expect(keys(result)).toContain('submission.client.sellersubmission.pattern.error');
    });

    it('no error when a valid Y/N value', () => {
      const result = validateSubmissionMetadata({ ...valid(), sellerSubmission: 'N' });
      expect(keys(result)).not.toContain('submission.client.sellersubmission.required.error');
      expect(keys(result)).not.toContain('submission.client.sellersubmission.pattern.error');
    });
  });

  describe('telephone (optional, ^\\d{10}$)', () => {
    it.each(['', '   ', '2505551234', ' 2505551234 '])('accepts %j', (telephone) => {
      expect(keys(validateSubmissionMetadata({ ...valid(), telephone }))).toEqual([]);
    });

    it.each(['250-555-1234', '250 555 1234', '(250)5551234', '250555123', '25055512345', '250555123x'])(
      'pattern error for %j',
      (telephone) => {
        const result = validateSubmissionMetadata({ ...valid(), telephone });
        expect(keys(result)).toEqual(['submission.client.telephone.pattern.error']);
        expect(result.messages[0].message).toBe(
          'Telephone Number must be 10 digits, starting with the area code, with no spaces or dashes. For example: 6045542233.',
        );
      },
    );
  });

  it('reports errors for every invalid field at once', () => {
    const result = validateSubmissionMetadata({
      submissionClientNumber: '',
      submissionClientLocnCode: 'ab',
      monthComplete: '',
      sellerSubmission: 'zz',
      telephone: '250-555-1234',
    });
    expect(result.hasErrors()).toBe(true);
    expect(keys(result)).toEqual([
      'submission.client.clientnumber.required.error',
      'submission.client.locationcode.pattern.error',
      'submission.client.monthcomplete.required.error',
      'submission.client.sellersubmission.pattern.error',
      'submission.client.telephone.pattern.error',
    ]);
  });
});
