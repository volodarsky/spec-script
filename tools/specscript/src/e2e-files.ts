// Файл для команды с @file: в сценарии — сведения о нём (номер, имя, вид, размер), по сети уходит настоящее содержимое такого вида и размера.
import { crc32 } from 'node:zlib';
import { FILE_PARAMS, OFFICE } from './files.ts';
import type { IR } from './lib.ts';

type Args = Record<string, any>;
const ascii = (s: string) => Buffer.from(s, 'latin1');
// начало, по которому сервис узнаёт вид (http.DetectContentType)
const HEAD: Record<string, Buffer> = {
  'application/pdf': ascii('%PDF-'), 'image/jpeg': ascii('\xff\xd8\xff'), 'image/png': ascii('\x89PNG\r\n\x1a\n'), 'image/gif': ascii('GIF89a'), 'image/webp': ascii('RIFF\0\0\0\0WEBPVP'),
  'application/zip': ascii('PK\x03\x04'), 'text/plain': ascii('a'), 'text/html': ascii('<!DOCTYPE HTML>'),
};
const DIR: Record<string, string> = Object.fromEntries(OFFICE.map((t, i) => [t, ['word', 'xl', 'ppt'][i]]));
const LIMIT = 256 * 1024 ** 2;

// архив без сжатия: каталог документа Office и запись, которая добирает размер
function office(dir: string, size: number): Buffer | undefined {
  const names = ['[Content_Types].xml', `${dir}/data.xml`].map(ascii), pad = size - names.reduce((n, x) => n + 30 + 46 + 2 * x.length, 22);
  if (pad < 0) return;
  const local: Buffer[] = [], central: Buffer[] = [];
  let at = 0;
  names.forEach((name, i) => {
    const data = Buffer.alloc(i ? pad : 0, 0x20), common = Buffer.alloc(26);
    common.writeUInt16LE(20, 0); common.writeUInt32LE(crc32(data), 10); common.writeUInt32LE(data.length, 14); common.writeUInt32LE(data.length, 18); common.writeUInt16LE(name.length, 22);
    const entry = Buffer.alloc(46);
    entry.write('PK\x01\x02', 'latin1'); entry.writeUInt16LE(20, 4); common.copy(entry, 6); entry.writeUInt32LE(at, 42);
    local.push(ascii('PK\x03\x04'), common, name, data); central.push(entry, name);
    at += 30 + name.length + data.length;
  });
  const end = Buffer.alloc(22), list = Buffer.concat(central);
  end.write('PK\x05\x06', 'latin1'); end.writeUInt16LE(2, 8); end.writeUInt16LE(2, 10); end.writeUInt32LE(list.length, 12); end.writeUInt32LE(at, 16);
  return Buffer.concat([...local, list, end]);
}

/** Содержимое по сведениям из сценария; строка — почему такого файла не собрать. */
export function fileBytes(args: Args): Buffer | string {
  const type = args.contentType, size = Number(args.size);
  if (typeof type !== 'string' || typeof args.fileId !== 'string' || typeof args.fileName !== 'string' || !Number.isInteger(size) || size < 0) return 'сведения о файле в сценарии неполные';
  if (size > LIMIT) return `файл больше ${LIMIT / 1024 ** 2} МБ прогон не передаёт`;
  if (!size) return Buffer.alloc(0);
  const made = DIR[type] ? office(DIR[type], size) : (() => {
    const head = HEAD[type] ?? ascii('\0');   // незнакомый вид: содержимое, которое сервис не узнает
    return size < head.length ? undefined : Buffer.concat([head, Buffer.alloc(size - head.length, 0x20)]);
  })();
  return made ?? `файла вида ${type} размером ${size} Б не бывает: вид узнают по содержимому`;
}

/** Остальные параметры команды — поле input формы. */
export const withoutFile = (xs: Args): Args => Object.fromEntries(Object.entries(xs).filter(([k]) => !(FILE_PARAMS as readonly string[]).includes(k)));

export function fileForm(args: Args, input: Args): FormData {
  const f = new FormData(), bytes = fileBytes(args);
  if (typeof bytes === 'string') throw new Error(bytes);
  if (Object.keys(input).length) f.append('input', new Blob([JSON.stringify(input)], { type: 'application/json' }));
  f.append('file', new Blob([new Uint8Array(bytes)], { type: args.contentType }), args.fileName);
  return f;
}

/** Код ответа, если отказал сам приём файла. */
export const FILE_STATUS: Record<string, number> = { FileTooLarge: 413, FileTypeNotAllowed: 415 };

/** Отказы, которые даёт приём файла, а не команда. */
export const FILE_REFUSALS = new Set(['FileTooLarge', 'FileTypeNotAllowed', 'FileEmpty']);

export const takesFile = (ir: IR, command: string) => Object.values<any>(ir.aggregates).some(a => a.commands[command]?.file);
