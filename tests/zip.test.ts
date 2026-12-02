import { describe, expect, it } from 'vitest';
import { buildZip, crc32Blob, crc32Update, entryBlob, readZipDirectory } from '../src/shared/zip/zip.ts';

const enc = new TextEncoder();

async function makeEntries() {
  const files = [
    { name: 'wip.json', blob: new Blob([enc.encode('{"format":1}')]) },
    { name: 'files/abc.wav', blob: new Blob([new Uint8Array(70_001).map((_, i) => (i * 31) & 0xff)]) },
    { name: 'analysis/x.bin', blob: new Blob([new Float32Array([1, 2, 3])]) },
    { name: 'files/ünïcødé name.jpg', blob: new Blob([enc.encode('jpeg?')]) },
  ];
  return Promise.all(files.map(async (f) => ({ ...f, crc32: await crc32Blob(f.blob, undefined, 4096) })));
}

describe('crc32', () => {
  it('matches the standard check value', () => {
    expect(crc32Update(0, enc.encode('123456789'))).toBe(0xcbf43926);
  });
  it('gives the same value in chunks', async () => {
    const data = new Uint8Array(100_003).map((_, i) => (i * 7) & 0xff);
    expect(await crc32Blob(new Blob([data]), undefined, 999)).toBe(crc32Update(0, data));
  });
});

describe('zip round trip', () => {
  for (const forceZip64 of [false, true]) {
    it(`reads back what it wrote${forceZip64 ? ' (ZIP64)' : ''}`, async () => {
      const entries = await makeEntries();
      const zip = buildZip(entries, { forceZip64 });
      const dir = await readZipDirectory(zip);
      expect(dir.map((d) => d.name)).toEqual(entries.map((e) => e.name));
      for (let i = 0; i < dir.length; i++) {
        const b = await entryBlob(zip, dir[i]);
        expect(b.size).toBe(entries[i].blob.size);
        expect(new Uint8Array(await b.arrayBuffer())).toEqual(new Uint8Array(await entries[i].blob.arrayBuffer()));
        expect(await crc32Blob(b)).toBe(dir[i].crc32);
      }
    });
  }

  it('detects a damaged entry by CRC', async () => {
    const entries = await makeEntries();
    const bytes = new Uint8Array(await buildZip(entries).arrayBuffer());
    const wavEntry = (await readZipDirectory(new Blob([bytes])))[1];
    // flip one byte inside the wav entry's data (local header is 30 bytes + name)
    const dataStart = wavEntry.localOffset + 30 + 'files/abc.wav'.length;
    bytes[dataStart + 500] ^= 0xff;
    const damaged = await entryBlob(new Blob([bytes]), wavEntry);
    expect(damaged.size).toBe(entries[1].blob.size);
    expect(await crc32Blob(damaged)).not.toBe(wavEntry.crc32);
  });
});
