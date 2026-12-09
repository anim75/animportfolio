// Minimal streaming ZIP writer (stored, no compression) — enough to bundle PDFs, which are already compressed.

const TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(buf: Uint8Array) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

type Entry = { name: Buffer; crc: number; size: number; offset: number };

export function zipStream(files: AsyncIterable<{ name: string; data: Uint8Array }>): ReadableStream<Uint8Array> {
  const entries: Entry[] = [];
  let offset = 0;
  const it = files[Symbol.asyncIterator]();
  const now = new Date();
  const dosTime = ((now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1)) & 0xffff;
  const dosDate = (((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()) & 0xffff;
  let finished = false;

  return new ReadableStream<Uint8Array>({
    async pull(ctrl) {
      if (finished) return ctrl.close();
      const next = await it.next();
      if (!next.done) {
        const { name, data } = next.value;
        const nb = Buffer.from(name, "utf8");
        const crc = crc32(data);
        const h = Buffer.alloc(30);
        h.writeUInt32LE(0x04034b50, 0);
        h.writeUInt16LE(20, 4);
        h.writeUInt16LE(0x0800, 6); // UTF-8 names
        h.writeUInt16LE(0, 8);
        h.writeUInt16LE(dosTime, 10);
        h.writeUInt16LE(dosDate, 12);
        h.writeUInt32LE(crc, 14);
        h.writeUInt32LE(data.length, 18);
        h.writeUInt32LE(data.length, 22);
        h.writeUInt16LE(nb.length, 26);
        h.writeUInt16LE(0, 28);
        entries.push({ name: nb, crc, size: data.length, offset });
        offset += h.length + nb.length + data.length;
        ctrl.enqueue(new Uint8Array(Buffer.concat([h, nb])));
        ctrl.enqueue(data);
        return;
      }
      const parts: Buffer[] = [];
      let cdSize = 0;
      for (const e of entries) {
        const c = Buffer.alloc(46);
        c.writeUInt32LE(0x02014b50, 0);
        c.writeUInt16LE(20, 4);
        c.writeUInt16LE(20, 6);
        c.writeUInt16LE(0x0800, 8);
        c.writeUInt16LE(0, 10);
        c.writeUInt16LE(dosTime, 12);
        c.writeUInt16LE(dosDate, 14);
        c.writeUInt32LE(e.crc, 16);
        c.writeUInt32LE(e.size, 20);
        c.writeUInt32LE(e.size, 24);
        c.writeUInt16LE(e.name.length, 28);
        c.writeUInt32LE(e.offset, 42);
        parts.push(c, e.name);
        cdSize += c.length + e.name.length;
      }
      const end = Buffer.alloc(22);
      end.writeUInt32LE(0x06054b50, 0);
      end.writeUInt16LE(entries.length, 8);
      end.writeUInt16LE(entries.length, 10);
      end.writeUInt32LE(cdSize, 12);
      end.writeUInt32LE(offset, 16);
      parts.push(end);
      ctrl.enqueue(new Uint8Array(Buffer.concat(parts)));
      finished = true;
      ctrl.close();
    },
  });
}
