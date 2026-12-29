/** Turns anything a converter or library throws into a message safe to show. */
import { ConversionError, isConversionError, type ConversionErrorCode } from './types';

function describe(error: unknown): { name: string; message: string } {
  if (typeof error !== 'object' || error === null) {
    return { name: '', message: String(error ?? 'unknown error') };
  }
  const { name, message } = error as { name?: unknown; message?: unknown };
  return { name: String(name ?? ''), message: String(message ?? 'unknown error') };
}

function classify(error: unknown, ext: string): [ConversionErrorCode, string] {
  const { name, message } = describe(error);
  const kind = ext ? ext.toUpperCase() : 'this';
  const file = ext === 'pdf' ? 'PDF' : 'file';
  if (name === 'AbortError') return ['aborted', 'Conversion stopped.'];
  if (name === 'PasswordException' || /password|encrypted/i.test(message)) {
    return [
      'password',
      `This ${file} is password-protected. Remove the password${ext === 'pdf' ? ' (or print it to a new PDF)' : ''} and add it again.`,
    ];
  }
  if (name === 'InvalidPDFException' || /invalid pdf/i.test(message)) {
    return ['damaged', 'This PDF looks damaged or incomplete, so it could not be read.'];
  }
  if (/central directory|corrupted zip|is this a zip|zip file|unsupported compression/i.test(message)) {
    return ['damaged', `This file looks damaged, or it is not really a ${kind} file.`];
  }
  if (name === 'NotReadableError' || name === 'NotFoundError' || /could not be read/i.test(message)) {
    return [
      'unreadable',
      'The browser could not read this file. It may have been moved, renamed or still be syncing; add it again.',
    ];
  }
  if (name === 'RangeError' || /out of memory|allocation failed|array buffer/i.test(message)) {
    return [
      'too-large',
      'This file is too large to convert in this browser. Try a smaller part of it, or a desktop browser.',
    ];
  }
  if (name === 'SyntaxError' && /json/i.test(message)) {
    return ['invalid-json', 'This file is not valid JSON, so it could not be read.'];
  }
  return ['unknown', `Part of this file could not be converted: ${message.slice(0, 200)}`];
}

export function toConversionError(error: unknown, ext: string): ConversionError {
  if (isConversionError(error)) return error;
  const [code, message] = classify(error, ext);
  return new ConversionError(code, message, { cause: error });
}
