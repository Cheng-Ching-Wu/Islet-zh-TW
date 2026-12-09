// Read one key from a live LevelDB directory without taking its lock or opening it for writes.
const fs = require("node:fs/promises");
const path = require("node:path");

const FILE_LIMIT = 16 * 1024 * 1024;
const LOG_BLOCK = 32768;
const TABLE_MAGIC = 0xdb4775248b80fb57n;
const crcTable = Uint32Array.from({ length: 256 }, (_, byte) => {
  for (let i = 0; i < 8; i++) byte = (byte >>> 1) ^ ((byte & 1) ? 0x82f63b78 : 0);
  return byte;
});

function maskedChecksum(...parts) {
  let crc = 0xffffffff;
  for (const part of parts) for (const byte of part) crc = crcTable[(crc ^ byte) & 255] ^ (crc >>> 8);
  crc ^= 0xffffffff;
  return (((crc >>> 15) | (crc << 17)) + 0xa282ead8) >>> 0;
}

function reader(bytes) {
  let at = 0;
  function take(size) {
    if (size < 0 || size > bytes.length - at) throw new Error("Invalid LevelDB size");
    const part = bytes.subarray(at, at + size);
    at += size;
    return part;
  }
  function uint() {
    let value = 0;
    for (let scale = 1; scale < 2 ** 56; scale *= 128) {
      const byte = take(1)[0];
      value += (byte & 127) * scale;
      if (!Number.isSafeInteger(value)) break;
      if (byte < 128) return value;
    }
    throw new Error("Invalid LevelDB integer");
  }
  return { take, uint, field: () => take(uint()), remaining: () => bytes.length - at };
}

function* logRecords(bytes) {
  let fragments = [];
  for (let at = 0; at + 7 <= bytes.length;) {
    const remaining = LOG_BLOCK - at % LOG_BLOCK;
    if (remaining < 7) { at += remaining; continue; }
    const size = bytes.readUInt16LE(at + 4), type = bytes[at + 6];
    if (!size && !type) { at += remaining; continue; }
    const end = at + 7 + size;
    if (end > bytes.length) break; // Chrome may still be appending this record.
    if (size + 7 > remaining || maskedChecksum(bytes.subarray(at + 6, end)) !== bytes.readUInt32LE(at)) {
      throw new Error("Invalid LevelDB log record");
    }
    const body = bytes.subarray(at + 7, end);
    at = end;
    if (type === 1) { fragments = []; yield body; }
    else if (type === 2) fragments = [body];
    else if ((type === 3 || type === 4) && fragments.length) {
      fragments.push(body);
      if (type === 4) { yield Buffer.concat(fragments); fragments = []; }
    } else throw new Error("Invalid LevelDB log fragment");
  }
}

function activeFiles(bytes) {
  const tables = new Set();
  let log = 0, previous = 0;
  for (const record of logRecords(bytes)) {
    const r = reader(record);
    while (r.remaining()) {
      switch (r.uint()) {
        case 1: r.field(); break; // comparator
        case 2: log = r.uint(); break;
        case 3: case 4: r.uint(); break; // next file and last sequence
        case 5: r.uint(); r.field(); break; // compact pointer
        case 6: r.uint(); tables.delete(r.uint()); break;
        case 7: r.uint(); tables.add(r.uint()); r.uint(); r.field(); r.field(); break;
        case 9: previous = r.uint(); break;
        default: throw new Error("Unsupported LevelDB manifest tag");
      }
    }
  }
  return { log, previous, tables };
}

function readBatches(bytes, key, found) {
  for (const record of logRecords(bytes)) {
    const r = reader(record);
    const sequence = r.take(8).readBigUInt64LE();
    const count = r.take(4).readUInt32LE();
    for (let index = 0; index < count; index++) {
      const type = r.take(1)[0];
      if (type !== 0 && type !== 1) throw new Error("Invalid LevelDB write type");
      const name = r.field(), value = type === 1 ? r.field() : null;
      if (name.equals(key)) found(sequence + BigInt(index), value);
    }
    if (r.remaining()) throw new Error("Invalid LevelDB write batch");
  }
}

function snappy(bytes) {
  const r = reader(bytes), size = r.uint();
  if (size > FILE_LIMIT) throw new Error("Oversized LevelDB block");
  const out = Buffer.alloc(size);
  let written = 0;
  while (r.remaining()) {
    const tag = r.take(1)[0], type = tag & 3, lengthBits = tag >>> 2;
    if (type === 0) {
      const length = 1 + (lengthBits < 60 ? lengthBits : r.take(lengthBits - 59).readUIntLE(0, lengthBits - 59));
      if (written + length > size) throw new Error("Invalid LevelDB literal length");
      r.take(length).copy(out, written);
      written += length;
    } else {
      const length = type === 1 ? ((tag >>> 2) & 7) + 4 : lengthBits + 1;
      const offset = type === 1 ? ((tag & 0xe0) << 3) + r.take(1)[0] : type === 2 ? r.take(2).readUInt16LE() : r.take(4).readUInt32LE();
      if (!offset || offset > written || written + length > size) throw new Error("Invalid LevelDB copy");
      for (let i = 0; i < length; i++, written++) out[written] = out[written - offset];
    }
  }
  if (written !== size) throw new Error("Incomplete LevelDB block");
  return out;
}

function tableBlock(table, handle) {
  const r = reader(handle);
  const start = r.uint(), size = r.uint(), end = start + size;
  if (end + 5 > table.length - 48) throw new Error("Invalid LevelDB table block");
  if (maskedChecksum(table.subarray(start, end + 1)) !== table.readUInt32LE(end + 1)) throw new Error("Invalid LevelDB table checksum");
  const bytes = table.subarray(start, end), compression = table[end];
  if (compression === 0) return bytes;
  if (compression === 1) return snappy(bytes);
  throw new Error("Unsupported LevelDB compression");
}

function* entries(block) {
  const trailer = block.readUInt32LE(block.length - 4) * 4 + 4;
  if (trailer > block.length) throw new Error("Invalid LevelDB block trailer");
  const r = reader(block.subarray(0, block.length - trailer));
  let key = Buffer.alloc(0);
  while (r.remaining()) {
    const common = r.uint(), suffix = r.uint(), length = r.uint();
    if (common > key.length || common + suffix > 65536) throw new Error("Invalid LevelDB key prefix");
    key = Buffer.concat([key.subarray(0, common), r.take(suffix)]);
    yield [key, r.take(length)];
  }
}

function readTable(table, key, found) {
  if (table.length < 48 || table.readBigUInt64LE(table.length - 8) !== TABLE_MAGIC) throw new Error("Invalid LevelDB table footer");
  const footer = table.subarray(table.length - 48, table.length - 8);
  const handles = reader(footer);
  handles.uint(); handles.uint(); // meta-index handle
  const index = tableBlock(table, footer.subarray(footer.length - handles.remaining()));
  for (const [, handle] of entries(index)) {
    for (const [internalKey, value] of entries(tableBlock(table, handle))) {
      if (internalKey.length !== key.length + 8 || !internalKey.subarray(0, key.length).equals(key)) continue;
      const tag = internalKey.readBigUInt64LE(key.length), type = tag & 255n;
      if (type !== 0n && type !== 1n) throw new Error("Invalid LevelDB table type");
      found(tag >> 8n, type === 1n ? value : null);
    }
  }
}

async function readBounded(file, limit = FILE_LIMIT) {
  const handle = await fs.open(file, "r");
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size > limit) throw new Error("Unsupported LevelDB file size");
    const bytes = Buffer.alloc(stat.size);
    let offset = 0;
    while (offset < bytes.length) {
      const { bytesRead } = await handle.read(bytes, offset, bytes.length - offset, offset);
      if (!bytesRead) throw new Error("LevelDB file changed during read");
      offset += bytesRead;
    }
    return bytes;
  } finally { await handle.close(); }
}

async function readValue(dir, name) {
  const key = Buffer.from(name);
  const currentFile = path.join(dir, "CURRENT");
  const current = (await readBounded(currentFile, 128)).toString("ascii").trim();
  if (!/^MANIFEST-\d+$/.test(current)) throw new Error("Invalid LevelDB manifest name");
  const manifestFile = path.join(dir, current);
  const manifest = await readBounded(manifestFile);
  const active = activeFiles(manifest);
  const files = (await fs.readdir(dir, { withFileTypes: true })).flatMap(entry => {
    const match = /^(\d+)\.(log|ldb|sst)$/.exec(entry.name);
    return entry.isFile() && match ? [{ file: entry.name, number: Number(match[1]), log: match[2] === "log" }] : [];
  });
  const tables = files.filter(f => !f.log && active.tables.has(f.number));
  if (tables.length !== active.tables.size) throw new Error("LevelDB changed during read");
  const logs = files.filter(f => f.log && (f.number >= active.log || f.number === active.previous));
  const selected = [...tables, ...logs];
  if (selected.length > 32) throw new Error("Too many LevelDB files");
  let latest = -1n, value = null;
  for (const entry of selected) {
    (entry.log ? readBatches : readTable)(await readBounded(path.join(dir, entry.file)), key, (sequence, next) => {
      if (sequence > latest) { latest = sequence; value = next; }
    });
  }
  if ((await readBounded(currentFile, 128)).toString("ascii").trim() !== current || !(await readBounded(manifestFile)).equals(manifest)) {
    throw new Error("LevelDB changed during read");
  }
  return value;
}

module.exports = { readValue };
