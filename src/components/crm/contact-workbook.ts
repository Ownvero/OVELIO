// Loaded only for .xlsx. Read values from a single worksheet in the browser. Never render workbook
// markup, follow an external relationship, resolve a formula or submit the archive to the server.
import Papa from 'papaparse';
import { BlobReader, ZipReader, type FileEntry } from '@zip.js/zip.js/lib/zip-core-native.js';

const maxExpanded = 12_000_000;
const maxOutput = 25_000_000;
const maxColumns = 128;
const maxRows = 50_000;
const maxCells = 500_000;

class WorkbookError extends Error {}
const invalid = () => new WorkbookError('Choose a valid, unencrypted XLSX workbook or export a CSV.');
const oversized = () => new WorkbookError('This worksheet is too large. Use a smaller workbook or export a CSV.');
const elements = (node: Document | Element, name: string) => Array.from(node.getElementsByTagNameNS('*', name));

async function workbookParts(file: Blob) {
  const reader = new ZipReader(new BlobReader(file), {
    strictness: 'strict', checkCrc32: true, checkOverlappingEntry: true, useWebWorkers: false,
  });
  const entries = new Map<string, FileEntry>();
  let remaining = maxExpanded;
  async function xml(name: string, root: string) {
    const entry = entries.get(name);
    if (!entry) throw invalid();
    if (entry.uncompressedSize > remaining) throw oversized();
    // Count streamed bytes too. Declared ZIP sizes alone cannot bound untrusted input.
    let source = '';
    const decoder = new TextDecoder('utf-8', { fatal: true });
    await entry.getData(new WritableStream<Uint8Array>({ write(chunk) {
      remaining -= chunk.byteLength;
      if (remaining < 0) throw oversized();
      source += decoder.decode(chunk, { stream: true });
    } }));
    source += decoder.decode();
    if (/<!DOCTYPE|<!ENTITY|<\?xml-stylesheet/i.test(source)) throw invalid();
    const doc = new DOMParser().parseFromString(source, 'application/xml');
    if (doc.documentElement.localName !== root || elements(doc, 'parsererror').length) throw invalid();
    return doc;
  }
  try {
    let count = 0;
    for await (const entry of reader.getEntriesGenerator()) {
      if (++count > 256) throw oversized();
      if (entry.encrypted || /(?:^|\/)(?:vbaProject|activeX|embeddings|externalLinks|macrosheets|connections)(?:\/|\.|$)/i.test(entry.filename)) throw invalid();
      if (!entry.directory) entries.set(entry.filename, entry);
    }
    const types = await xml('[Content_Types].xml', 'Types');
    if (elements(types, 'Override').some(item => /macroEnabled|vbaProject|activeX/i.test(item.getAttribute('ContentType') ?? ''))) throw invalid();
    const workbook = await xml('xl/workbook.xml', 'workbook');
    const sheet = elements(workbook, 'sheet')[0];
    if (!sheet || (sheet.getAttribute('state') ?? 'visible') !== 'visible') throw new WorkbookError('Make the first worksheet visible before importing.');
    const id = Array.from(sheet.attributes).find(item => item.localName === 'id')?.value;
    const rels = await xml('xl/_rels/workbook.xml.rels', 'Relationships');
    const rel = elements(rels, 'Relationship').find(item => item.getAttribute('Id') === id);
    const target = rel?.getAttribute('Target')?.replace(/^\/xl\//, '');
    if (!target || !/^worksheets\/[a-z0-9_-]+\.xml$/i.test(target) || rel?.getAttribute('TargetMode') === 'External') throw invalid();
    const shared = entries.has('xl/sharedStrings.xml') ? elements(await xml('xl/sharedStrings.xml', 'sst'), 'si').map(textValue) : [];
    return { sheet: await xml('xl/' + target, 'worksheet'), shared };
  } finally {
    await reader.close();
  }
}

function textValue(node: Element) {
  return elements(node, 't').filter(part => part.parentElement?.localName !== 'rPh').map(part => part.textContent ?? '').join('');
}

function cellValue(cell: Element, shared: string[]) {
  const type = cell.getAttribute('t') ?? 'n';
  if (type === 'inlineStr') return textValue(cell);
  const value = elements(cell, 'v')[0]?.textContent ?? '';
  if (type === 's') {
    if (!/^\d+$/.test(value) || shared[Number(value)] === undefined) throw invalid();
    return shared[Number(value)];
  }
  if (type === 'b') return value === '1' ? 'TRUE' : 'FALSE';
  if (type === 'e') throw new WorkbookError('Correct worksheet cell errors before importing.');
  if (!['n', 'str', 'd'].includes(type)) throw invalid();
  return value;
}

function columnIndex(reference: string) {
  const letters = /^([A-Z]{1,3})[1-9]\d{0,6}$/.exec(reference)?.[1];
  if (!letters) throw invalid();
  let column = 0;
  for (const letter of letters) column = column * 26 + letter.charCodeAt(0) - 64;
  return column - 1;
}

export async function contactWorkbookCsv(file: Blob): Promise<string> {
  try {
    if (file.size > 25_000_000) throw oversized();
    const { sheet, shared } = await workbookParts(file);
    if (elements(sheet, 'f').length) throw new WorkbookError('The first worksheet contains formulas. Paste values only and try again.');
    const data = elements(sheet, 'sheetData')[0];
    if (!data) throw invalid();
    const rows: string[][] = [];
    let width = 0;
    let characters = 0;
    for (const source of elements(data, 'row')) {
      const row: string[] = [];
      for (const cell of elements(source, 'c')) {
        const ref = cell.getAttribute('r');
        const index = ref ? columnIndex(ref) : row.length;
        if (index >= maxColumns) throw oversized();
        if (index < row.length) throw invalid();
        const value = cellValue(cell, shared);
        // A short shared-string reference can repeat a very long value thousands of times.
        characters += value.length;
        if (characters > maxOutput || value.length > 32_767) throw oversized();
        while (row.length < index) row.push('');
        row.push(value);
      }
      if (!row.some(value => value.trim())) continue;
      if (!width) {
        const headers = row.map(value => value.trim().toLowerCase());
        if (headers.includes('') || new Set(headers).size !== headers.length) throw new WorkbookError('Give every column a different, non-empty header.');
        width = row.length;
      }
      if (row.length > width && row.slice(width).some(value => value.trim())) throw new WorkbookError('Add headers for all columns containing contact data.');
      if (rows.length > maxRows || (rows.length + 1) * width > maxCells) throw oversized();
      row.length = width;
      rows.push(row);
    }
    if (rows.length < 2) throw new WorkbookError('Include column headers and at least one contact in the first worksheet.');
    const csv = Papa.unparse(rows);
    if (new TextEncoder().encode(csv).length > maxOutput) throw oversized();
    return csv;
  } catch (error) {
    if (error instanceof WorkbookError) throw error;
    throw invalid();
  }
}
