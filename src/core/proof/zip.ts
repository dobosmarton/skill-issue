import { promisify } from "node:util";
import { inflateRaw } from "node:zlib";

/**
 * Where a zip archive keeps its numbers, counted in bytes. It ends with a record that says where
 * the directory starts. The directory says where each file starts, and how large it is.
 */
const END_RECORD = { mark: Buffer.from("PK\x05\x06", "latin1"), directoryStart: 16 };
const DIRECTORY = { compressedSize: 20, fileStart: 42 };
/** Right before each file. Its own length depends on the two texts at its end. */
const FILE_HEADER = { nameLength: 26, extraLength: 28, length: 30 };
/** Far more than any list needs, so that a tiny download cannot fill the memory. */
const MAX_SIZE = 100_000_000;

const inflate = promisify(inflateRaw);

/** The first file in a zip archive. */
export const firstFileInZip = async (archive: Buffer): Promise<Buffer> => {
  const end = archive.lastIndexOf(END_RECORD.mark);
  if (end === -1) throw new Error("this is not a zip archive");
  const directory = archive.readUInt32LE(end + END_RECORD.directoryStart);
  const size = archive.readUInt32LE(directory + DIRECTORY.compressedSize);
  const header = archive.readUInt32LE(directory + DIRECTORY.fileStart);
  const texts =
    archive.readUInt16LE(header + FILE_HEADER.nameLength) +
    archive.readUInt16LE(header + FILE_HEADER.extraLength);
  const start = header + FILE_HEADER.length + texts;
  return inflate(archive.subarray(start, start + size), { maxOutputLength: MAX_SIZE });
};
