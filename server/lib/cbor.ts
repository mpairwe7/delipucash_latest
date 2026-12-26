const MAX_CBOR_BYTES = 64 * 1024;
const MAX_CBOR_DEPTH = 16;
const MAX_UINT64 = 0xffffffffffffffffn;
const UTF8_DECODER = new TextDecoder('utf-8', { fatal: true });

export type CborValue =
  | number
  | bigint
  | boolean
  | null
  | string
  | Buffer
  | CborValue[]
  | Map<CborValue, CborValue>;

export class CborDecodeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CborDecodeError';
  }
}

class CborReader {
  readonly buf: Buffer;
  offset = 0;

  constructor(buf: Buffer) {
    this.buf = buf;
  }

  private ensureAvailable(count: number): void {
    if (count < 0 || this.offset + count > this.buf.length) {
      throw new CborDecodeError('Unexpected end of CBOR input');
    }
  }

  private readUint8(): number {
    this.ensureAvailable(1);
    const v = this.buf.readUInt8(this.offset);
    this.offset += 1;
    return v;
  }

  private readArgument(ai: number): bigint {
    if (ai < 24) return BigInt(ai);
    if (ai === 24) {
      const v = BigInt(this.readUint8());
      if (v < 24n) throw new CborDecodeError('Non-canonical CBOR uint8 encoding');
      return v;
    }
    if (ai === 25) {
      this.ensureAvailable(2);
      const v = BigInt(this.buf.readUInt16BE(this.offset));
      this.offset += 2;
      if (v <= 0xffn) throw new CborDecodeError('Non-canonical CBOR uint16 encoding');
      return v;
    }
    if (ai === 26) {
      this.ensureAvailable(4);
      const v = BigInt(this.buf.readUInt32BE(this.offset));
      this.offset += 4;
      if (v <= 0xffffn) throw new CborDecodeError('Non-canonical CBOR uint32 encoding');
      return v;
    }
    if (ai === 27) {
      this.ensureAvailable(8);
      const v = this.buf.readBigUInt64BE(this.offset);
      this.offset += 8;
      if (v <= 0xffffffffn) throw new CborDecodeError('Non-canonical CBOR uint64 encoding');
      return v;
    }
    throw new CborDecodeError(`Unsupported CBOR additional info: ${ai}`);
  }

  private toSafeLength(n: bigint): number {
    if (n < 0n || n > BigInt(MAX_CBOR_BYTES)) {
      throw new CborDecodeError(`CBOR length out of bounds: ${n.toString()}`);
    }
    return Number(n);
  }

  readItem(depth: number): CborValue {
    if (depth > MAX_CBOR_DEPTH) {
      throw new CborDecodeError('CBOR nesting depth limit exceeded');
    }

    const initial = this.readUint8();
    const major = initial >> 5;
    const ai = initial & 0x1f;

    if (major === 0) {
      const val = this.readArgument(ai);
      return val <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(val) : val;
    }

    if (major === 1) {
      const val = -1n - this.readArgument(ai);
      return val >= BigInt(Number.MIN_SAFE_INTEGER) ? Number(val) : val;
    }

    if (major === 2) {
      const len = this.toSafeLength(this.readArgument(ai));
      this.ensureAvailable(len);
      const slice = Buffer.from(this.buf.subarray(this.offset, this.offset + len));
      this.offset += len;
      return slice;
    }

    if (major === 3) {
      const len = this.toSafeLength(this.readArgument(ai));
      this.ensureAvailable(len);
      let text: string;
      try {
        text = UTF8_DECODER.decode(this.buf.subarray(this.offset, this.offset + len));
      } catch {
        throw new CborDecodeError('Invalid UTF-8 in CBOR text string');
      }
      this.offset += len;
      return text;
    }

    if (major === 4) {
      const len = this.toSafeLength(this.readArgument(ai));
      const arr: CborValue[] = [];
      for (let i = 0; i < len; i += 1) {
        arr.push(this.readItem(depth + 1));
      }
      return arr;
    }

    if (major === 5) {
      const len = this.toSafeLength(this.readArgument(ai));
      const map = new Map<CborValue, CborValue>();
      for (let i = 0; i < len; i += 1) {
        const key = this.readItem(depth + 1);
        if (map.has(key)) {
          throw new CborDecodeError('Duplicate CBOR map key');
        }
        const value = this.readItem(depth + 1);
        map.set(key, value);
      }
      return map;
    }

    if (major === 7) {
      if (ai === 20) return false;
      if (ai === 21) return true;
      if (ai === 22 || ai === 23) return null;
      throw new CborDecodeError(`Unsupported CBOR simple value: ${ai}`);
    }

    throw new CborDecodeError(`Unsupported CBOR major type: ${major}`);
  }
}

export function decodeCbor(input: Buffer | Uint8Array): CborValue {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(input);
  if (buf.length === 0) {
    throw new CborDecodeError('Empty CBOR input');
  }
  if (buf.length > MAX_CBOR_BYTES) {
    throw new CborDecodeError(`CBOR payload exceeds ${MAX_CBOR_BYTES} bytes`);
  }
  const reader = new CborReader(buf);
  const value = reader.readItem(0);
  if (reader.offset !== buf.length) {
    throw new CborDecodeError('Trailing bytes after CBOR item');
  }
  return value;
}

function encodeHead(major: number, length: number | bigint): Buffer {
  const n = typeof length === 'bigint' ? length : BigInt(length);
  if (n < 0n || n > MAX_UINT64) {
    throw new CborDecodeError(`CBOR argument out of uint64 range: ${n.toString()}`);
  }
  const prefix = major << 5;
  if (n < 24n) {
    return Buffer.from([prefix | Number(n)]);
  }
  if (n <= 0xffn) {
    return Buffer.from([prefix | 24, Number(n)]);
  }
  if (n <= 0xffffn) {
    const out = Buffer.alloc(3);
    out.writeUInt8(prefix | 25, 0);
    out.writeUInt16BE(Number(n), 1);
    return out;
  }
  if (n <= 0xffffffffn) {
    const out = Buffer.alloc(5);
    out.writeUInt8(prefix | 26, 0);
    out.writeUInt32BE(Number(n), 1);
    return out;
  }
  const out = Buffer.alloc(9);
  out.writeUInt8(prefix | 27, 0);
  out.writeBigUInt64BE(n, 1);
  return out;
}

export function encodeCbor(value: CborValue): Buffer {
  if (value === null) return Buffer.from([0xf6]);
  if (value === false) return Buffer.from([0xf4]);
  if (value === true) return Buffer.from([0xf5]);

  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value)) {
      throw new CborDecodeError(`Non-integer CBOR number unsupported: ${value}`);
    }
    return value >= 0 ? encodeHead(0, value) : encodeHead(1, -1 - value);
  }

  if (typeof value === 'bigint') {
    return value >= 0n ? encodeHead(0, value) : encodeHead(1, -1n - value);
  }

  if (Buffer.isBuffer(value)) {
    return Buffer.concat([encodeHead(2, value.length), value]);
  }

  if (typeof value === 'string') {
    const utf8 = Buffer.from(value, 'utf8');
    return Buffer.concat([encodeHead(3, utf8.length), utf8]);
  }

  if (Array.isArray(value)) {
    return Buffer.concat([encodeHead(4, value.length), ...value.map(encodeCbor)]);
  }

  if (value instanceof Map) {
    const parts: Buffer[] = [encodeHead(5, value.size)];
    for (const [k, v] of value.entries()) {
      parts.push(encodeCbor(k), encodeCbor(v));
    }
    return Buffer.concat(parts);
  }

  throw new CborDecodeError(`Unsupported CBOR value type: ${typeof value}`);
}
