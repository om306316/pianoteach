import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { Inflate, strFromU8 } from 'fflate';
import { check, MAX_BYTES } from './common';

type RawElement = { [tag: string]: RawElement[] | string | Record<string, string> };

export class XmlElement {
  readonly tag: string;
  readonly attr: Record<string, string>;
  readonly children: XmlElement[] = [];
  readonly value: string = '';

  constructor(raw: RawElement) {
    this.tag = Object.keys(raw)[0];
    this.attr = (raw[':@'] as Record<string, string>) ?? {};
    for (const child of raw[this.tag] as RawElement[]) {
      if (typeof child['#text'] === 'string') this.value += child['#text'];
      else this.children.push(new XmlElement(child));
    }
    this.value = this.value.trim();
  }

  all(tag: string) { return this.children.filter(c => c.tag === tag); }
  get(tag: string) { return this.children.find(c => c.tag === tag); }
  text(tag: string) { return this.get(tag)?.value; }
}

function xml(bytes: Uint8Array): XmlElement {
  const input = strFromU8(bytes).replace(/^\uFEFF/, '');
  check(!input.includes('\uFFFD') && !input.includes('\0'), 'Export the MusicXML file as UTF-8.');
  // MusicXML exports usually declare an external DTD. Never load it or
  // permit an internal subset to define entities.
  check(!/<!ENTITY|<!DOCTYPE[^>]*\[/i.test(input), 'Custom XML entities are not supported.');
  let tags = 0;
  for (let i = 0; i < input.length; i++) {
    if (input[i] === '<' && ++tags > 300_000) throw new Error('Too many XML elements. Import a shorter score.');
  }
  const valid = XMLValidator.validate(input);
  if (valid !== true) throw new Error(`Invalid MusicXML syntax near line ${valid.err.line}.`);
  const parser = new XMLParser({
    preserveOrder: true, removeNSPrefix: true, attributeNamePrefix: '', ignoreAttributes: false,
    ignoreDeclaration: true, ignorePiTags: true, parseTagValue: false, maxNestedTags: 64,
    htmlEntities: true,
  });
  try {
    const roots: RawElement[] = parser.parse(input);
    if (roots.length === 1) return new XmlElement(roots[0]);
  } catch {
    // Avoid putting raw file contents from parser errors into a user-visible message.
  }
  throw new Error('Invalid or excessively nested MusicXML document.');
}

const crcTable = Uint32Array.from({ length: 256 }, (_, value) => {
  for (let j = 0; j < 8; j++) value = (value >>> 1) ^ ((value & 1) ? 0xedb88320 : 0);
  return value;
});

function crc32(data: Uint8Array) {
  let crc = 0xffffffff;
  for (const byte of data) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 255];
  return (crc ^ 0xffffffff) >>> 0;
}

interface Entry {
  data: Uint8Array;
  method: number;
  size: number;
  crc: number;
}

// Read the directory first. MusicXML permits arbitrary embedded PDFs and
// audio, which must never be decompressed or mistaken for a score.
function directory(bytes: Uint8Array): Map<string, Entry> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = (i: number) => view.getUint16(i, true);
  const u32 = (i: number) => view.getUint32(i, true);
  const invalid = 'Invalid or unsupported MXL archive.';
  let end = bytes.length - 22;
  while (end >= Math.max(0, bytes.length - 65557) && u32(end) !== 0x06054b50) end--;
  check(end >= 0 && u32(end) === 0x06054b50 && end + 22 + u16(end + 20) === bytes.length, invalid);
  const count = u16(end + 10);
  let offset = u32(end + 16);
  check(!u32(end + 4) && u16(end + 8) === count && count <= 128 && offset + u32(end + 12) === end, invalid);
  const entries = new Map<string, Entry>();
  for (let i = 0; i < count; i++) {
    check(offset + 46 <= end && u32(offset) === 0x02014b50 && !(u16(offset + 8) & 1), invalid);
    const method = u16(offset + 10);
    const packed = u32(offset + 20);
    const size = u32(offset + 24);
    const nameLength = u16(offset + 28);
    const name = strFromU8(bytes.subarray(offset + 46, offset + 46 + nameLength));
    const local = u32(offset + 42);
    check(nameLength && nameLength <= 1024 && !entries.has(name) && !name.startsWith('/')
      && !/[\\:\0]/.test(name) && !name.split('/').some(part => part === '..' || part === '.'), invalid);
    check(local + 30 <= offset && u32(local) === 0x04034b50 && u16(local + 8) === method
      && !(u16(local + 6) & 1) && u16(local + 26) === nameLength
      && strFromU8(bytes.subarray(local + 30, local + 30 + nameLength)) === name, invalid);
    const start = local + 30 + nameLength + u16(local + 28);
    check(start + packed <= u32(end + 16), invalid);
    entries.set(name, { data: bytes.subarray(start, start + packed), method, size, crc: u32(offset + 16) });
    offset += 46 + nameLength + u16(offset + 30) + u16(offset + 32);
  }
  check(offset === end, invalid);
  return entries;
}

function extract(entry: Entry | undefined, limit: number): Uint8Array {
  check(entry, 'The MXL archive is missing its container or declared score.');
  check(entry.size > 0 && entry.size <= limit, 'MXL content is empty or too large.');
  let bytes = entry.data;
  if (entry.method === 8) {
    // Do not trust a declared size to bound actual DEFLATE output.
    const out = new Uint8Array(entry.size);
    let pos = 0;
    try {
      const inflater = new Inflate(chunk => {
        out.set(chunk, pos);
        pos += chunk.length;
      });
      for (let i = 0; i < bytes.length; i += 2048) {
        inflater.push(bytes.subarray(i, i + 2048), i + 2048 >= bytes.length);
      }
    } catch {
      throw new Error('Invalid or oversized compressed MusicXML.');
    }
    bytes = out.subarray(0, pos);
  } else check(entry.method === 0, 'Unsupported MXL compression. Export an uncompressed MusicXML file.');
  check(bytes.length === entry.size && crc32(bytes) === entry.crc, 'Damaged MXL score.');
  return bytes;
}

export function readScore(
  bytes: Uint8Array, compressed: boolean, budget = { remaining: MAX_BYTES },
): XmlElement {
  if (compressed) {
    const entries = directory(bytes);
    const container = xml(extract(entries.get('META-INF/container.xml'), 65536));
    const path = container.get('rootfiles')?.get('rootfile')?.attr['full-path'];
    check(container.tag === 'container' && path && path !== 'META-INF/container.xml',
      'The MXL container does not declare a root score.');
    bytes = extract(entries.get(path), budget.remaining);
  }
  budget.remaining -= bytes.length;
  check(budget.remaining >= 0, 'Expanded MusicXML is too large. Import a shorter section.');
  const root = xml(bytes);
  check(root.tag === 'score-partwise' || root.tag === 'score-timewise',
    'Choose a single partwise or timewise MusicXML score, not a collection or other XML.');
  return root;
}
