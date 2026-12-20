/**
 * Minimal streaming ZIP writer (STORE method, no compression) using only
 * Node/Web APIs. Photos and PDFs are already compressed, so storing them
 * uncompressed keeps archive creation cheap and memory flat: each entry is
 * streamed into the response and discarded.
 *
 * Uses data descriptors (general purpose bit 3) so entry sizes/CRC are
 * written after the bytes. UTF-8 filenames are marked (bit 11).
 */

export type ZipEntrySource = {
  name: string;
  data: Buffer | Uint8Array | Blob | ReadableStream<Uint8Array> | AsyncIterable<Uint8Array>;
};

const LOCAL_FILE_HEADER = 0x04034b50;
const DATA_DESCRIPTOR = 0x08074b50;
const CENTRAL_DIR_HEADER = 0x02014b50;
const EOCD = 0x06054b50;
const FLAGS_UTF8_AND_DESCRIPTOR = 0x0808;
const METHOD_STORE = 0;
const MAX_UINT32 = 0xffffffff;

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32Update(crc: number, chunk: Uint8Array): number {
  let c = (crc ^ 0xffffffff) >>> 0;
  for (let i = 0; i < chunk.length; i++) {
    c = (CRC_TABLE[(c ^ chunk[i]) & 0xff] ^ (c >>> 8)) >>> 0;
  }
  return (c ^ 0xffffffff) >>> 0;
}

function u16(value: number): Uint8Array {
  const out = new Uint8Array(2);
  new DataView(out.buffer).setUint16(0, value & 0xffff, true);
  return out;
}

function u32(value: number): Uint8Array {
  const out = new Uint8Array(4);
  new DataView(out.buffer).setUint32(0, value >>> 0, true);
  return out;
}

function concat(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, part) => sum + part.byteLength, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.byteLength;
  }
  return out;
}

/** Normalizes a ZIP entry name: forward slashes, no absolute or parent paths. */
export function sanitizeZipEntryName(name: string): string {
  const parts = name
    .replace(/\\/g, '/')
    .split('/')
    .map((part) => part.trim())
    .filter((part) => part.length > 0 && part !== '.' && part !== '..')
    .map((part) => part.replace(/[\u0000-\u001f\u007f]/g, '_'));
  return parts.length > 0 ? parts.join('/') : 'file';
}

function dosTimestamp(date: Date): { time: number; date: number } {
  const year = Math.max(1980, date.getFullYear());
  const time = ((date.getHours() & 0x1f) << 11) | ((date.getMinutes() & 0x3f) << 5) | ((date.getSeconds() >> 1) & 0x1f);
  const day = ((year - 1980) << 9) | (((date.getMonth() + 1) & 0x0f) << 5) | (date.getDate() & 0x1f);
  return { time, date: day };
}

async function* iterateData(data: ZipEntrySource['data']): AsyncGenerator<Uint8Array> {
  if (data instanceof Uint8Array) {
    yield data;
    return;
  }
  if (typeof Blob !== 'undefined' && data instanceof Blob) {
    const reader = data.stream().getReader();
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) return;
        if (value && value.byteLength > 0) yield value;
      }
    } finally {
      reader.releaseLock();
    }
  } else if (typeof ReadableStream !== 'undefined' && data instanceof ReadableStream) {
    const reader = data.getReader();
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) return;
        if (value && value.byteLength > 0) yield value;
      }
    } finally {
      reader.releaseLock();
    }
  } else {
    for await (const chunk of data as AsyncIterable<Uint8Array>) {
      yield chunk;
    }
  }
}

type CentralRecord = {
  nameBytes: Uint8Array;
  crc: number;
  size: number;
  offset: number;
  time: number;
  date: number;
};

async function* zipChunks(entries: AsyncIterable<ZipEntrySource> | Iterable<ZipEntrySource>): AsyncGenerator<Uint8Array> {
  const encoder = new TextEncoder();
  const now = new Date();
  const { time, date } = dosTimestamp(now);
  const central: CentralRecord[] = [];
  let offset = 0;

  for await (const entry of entries) {
    const safeName = sanitizeZipEntryName(entry.name);
    const nameBytes = encoder.encode(safeName);
    if (nameBytes.byteLength > 0xffff) throw new Error('ZIP entry name too long');
    if (central.length >= 0xffff) throw new Error('Too many ZIP entries');
    if (offset > MAX_UINT32) throw new Error('ZIP archive too large');

    const localHeader = concat([
      u32(LOCAL_FILE_HEADER),
      u16(20), // version needed
      u16(FLAGS_UTF8_AND_DESCRIPTOR),
      u16(METHOD_STORE),
      u16(time),
      u16(date),
      u32(0), // crc (in data descriptor)
      u32(0), // compressed size (in data descriptor)
      u32(0), // uncompressed size (in data descriptor)
      u16(nameBytes.byteLength),
      u16(0), // extra length
      nameBytes,
    ]);
    yield localHeader;
    offset += localHeader.byteLength;

    let crc = 0;
    let size = 0;
    for await (const chunk of iterateData(entry.data)) {
      crc = crc32Update(crc, chunk);
      size += chunk.byteLength;
      if (size > MAX_UINT32) throw new Error('ZIP entry too large');
      offset += chunk.byteLength;
      yield chunk;
    }

    const descriptor = concat([
      u32(DATA_DESCRIPTOR),
      u32(crc),
      u32(size),
      u32(size),
    ]);
    yield descriptor;
    offset += descriptor.byteLength;

    central.push({ nameBytes, crc, size, offset: offset - descriptor.byteLength - size - localHeader.byteLength, time, date });
  }

  const centralOffset = offset;
  for (const record of central) {
    const header = concat([
      u32(CENTRAL_DIR_HEADER),
      u16(20), // version made by
      u16(20), // version needed
      u16(FLAGS_UTF8_AND_DESCRIPTOR),
      u16(METHOD_STORE),
      u16(record.time),
      u16(record.date),
      u32(record.crc),
      u32(record.size),
      u32(record.size),
      u16(record.nameBytes.byteLength),
      u16(0), // extra
      u16(0), // comment
      u16(0), // disk number start
      u16(0), // internal attributes
      u32(0), // external attributes
      u32(record.offset),
      record.nameBytes,
    ]);
    offset += header.byteLength;
    yield header;
  }
  const centralSize = offset - centralOffset;
  if (centralOffset > MAX_UINT32 || centralSize > MAX_UINT32) throw new Error('ZIP archive too large');

  const eocd = concat([
    u32(EOCD),
    u16(0), // this disk
    u16(0), // central directory disk
    u16(central.length),
    u16(central.length),
    u32(centralSize),
    u32(centralOffset),
    u16(0), // comment length
  ]);
  yield eocd;
}

/** Streaming ZIP archive (STORE) suitable as a Fetch `Response` body. */
export function createZipStream(entries: AsyncIterable<ZipEntrySource> | Iterable<ZipEntrySource>): ReadableStream<Uint8Array> {
  const iterator = zipChunks(entries)[Symbol.asyncIterator]();
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const { value, done } = await iterator.next();
        if (done) controller.close();
        else controller.enqueue(value);
      } catch (err) {
        controller.error(err);
      }
    },
    async cancel() {
      await iterator.return?.(undefined);
    },
  });
}
