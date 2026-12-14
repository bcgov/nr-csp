import { TextReader, Uint8ArrayWriter, ZipWriter } from '@zip.js/zip.js/lib/zip-core-native.js';
import { describe, expect, it } from 'vitest';

import { submissionFiles } from './submissionFiles';

async function archive(names: string[], contents = '<CSPSubmission/>', level = 6) {
  const writer = new ZipWriter(new Uint8ArrayWriter(), { useWebWorkers: false });
  for (const name of names) await writer.add(name, new TextReader(contents), { level });
  return new File([await writer.close()], 'group.ZIP');
}

describe('ZIP intake', () => {
  it('keeps paths distinct and ignores desktop metadata', async () => {
    const zip = await archive(['__MACOSX/._a.xml', 'a/one.xml', '.DS_Store', 'b/one.xml', 'two.XML']);
    const files = await submissionFiles(zip);
    expect(files.map((entry) => entry.label)).toEqual([
      'group.ZIP / a/one.xml',
      'group.ZIP / b/one.xml',
      'group.ZIP / two.XML',
    ]);
    expect(files[0].file.name).toBe('one.xml');
    expect(await files[0].file.text()).toBe('<CSPSubmission/>');
  });

  it('accepts a single XML inside a ZIP at the upload limit', async () => {
    const header = await archive(['data.xml'], 'x', 0);
    const zip = await archive(['data.xml'], 'x'.repeat(20 * 1024 * 1024 - header.size + 1), 0);
    expect(zip.size).toBe(20 * 1024 * 1024);
    const files = await submissionFiles(zip);
    expect(files[0].file.name).toBe('data.xml');
  });

  it('refuses an oversize ZIP before reading it', async () => {
    const zip = new File([], 'oversize.zip');
    Object.defineProperty(zip, 'size', { value: 20 * 1024 * 1024 + 1 });
    expect((await submissionFiles(zip))[0].error).toMatch(/too large/);
  });

  it.each([
    [['ok.xml', 'other.zip'], 'only XML'],
    [['.DS_Store'], 'no XML'],
    [['../invoice.xml'], 'cannot be read'],
    [Array.from({ length: 65 }, (_, i) => i + '.xml'), 'too many entries'],
  ] as const)('refuses an invalid archive (%s)', async (names, message) => {
    const files = await submissionFiles(await archive([...names]));
    expect(files).toHaveLength(1);
    expect(files[0].error).toContain(message);
  });

  it('applies the expansion limit cumulatively to all entries', async () => {
    const zip = await archive(['first.xml', 'second.xml'], 'x'.repeat(600_000));
    expect((await submissionFiles(zip))[0].error).toMatch(/expands too far/);
  });

  it('reports unreadable ZIPs and unsupported files', async () => {
    expect((await submissionFiles(new File(['bad'], 'broken.zip')))[0].error).toMatch(/cannot be read/);
    expect((await submissionFiles(new File(['bad'], 'other.pdf')))[0].error).toMatch(/Choose an XML/);
  });
});
