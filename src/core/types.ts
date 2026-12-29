/**
 * Contracts shared by src/core (converters) and src/ui (React).
 * See docs/ARCHITECTURE.md for data flow and lifecycle rules.
 */

/* ---------- Settings ---------- */

/** files: linked from images/. embed: data URIs inside the .md. none: text only. */
export type PictureMode = 'files' | 'embed' | 'none';

/** Options that affect conversion. Snapshotted when a file starts converting. */
export interface ConvertOptions {
  /** Resize pictures to at most 1600 px and re-encode them when that saves space. */
  readonly compress: boolean;
  /** Save drawn charts in PDFs as pictures. */
  readonly vector: boolean;
  /** Add a hidden page-number comment for each PDF page. */
  readonly markers: boolean;
}

/** Everything the user can set. Field names match the legacy storage format. */
export interface Settings extends ConvertOptions {
  /** Applied at preview and export time; never requires reconverting. */
  readonly pics: PictureMode;
}

export const DEFAULT_SETTINGS: Settings = {
  pics: 'files',
  compress: true,
  vector: true,
  markers: false,
};

export const SETTINGS_STORAGE_KEY = 'f2md-opt2';

/* ---------- Formats ---------- */

export type FormatKind =
  | 'pdf'
  | 'docx'
  | 'pptx'
  | 'sheet'
  | 'csv'
  | 'epub'
  | 'odf'
  | 'rtf'
  | 'html'
  | 'ipynb'
  | 'eml'
  | 'zip'
  | 'legacy'
  | 'image'
  | 'markdown'
  | 'text'
  | 'json'
  | 'code'
  | 'media'
  | 'unknown';

/* ---------- Assets ---------- */

/** A picture extracted from a document. Immutable; optimising returns new assets. */
export interface Asset {
  /** File name without a folder, for example "report-01.png". Unique per file. */
  readonly name: string;
  /** Lower-case extension without a dot. */
  readonly ext: string;
  /** Single-line alt text without square brackets. Never empty. */
  readonly alt: string;
  readonly blob: Blob;
}

export interface AssetInit {
  /** Defaults to the extension for blob.type, then "bin". */
  readonly ext?: string;
  /** Cleaned by the store. Defaults to "Image N". */
  readonly alt?: string;
}

/** Collects the pictures of one top-level file, including nested ZIP entries. */
export interface AssetStore {
  readonly base: string;
  readonly list: readonly Asset[];
  add(blob: Blob, init?: AssetInit): Asset;
  /** Markdown reference: ![alt](images/name). */
  ref(asset: Asset): string;
}

/* ---------- Converters ---------- */

/** One document in memory: a user's file or an entry inside an archive. */
export interface SourceFile {
  /** Display name. For archive entries, the full path inside the archive. */
  readonly name: string;
  /** Lower-case extension without a dot, corrected by sniffing; may be empty. */
  readonly ext: string;
  /**
   * Owned by the converter once it is called, which may transfer (detach) it.
   * Callers must not use it afterwards.
   */
  readonly buffer: ArrayBuffer;
}

/** Counts bytes inflated from archives, shared across nested archives. */
export interface InflateBudget {
  /** Call as bytes are produced. Throws ConversionError "archive-limit" when exceeded. */
  consume(bytes: number): void;
}

/**
 * Everything a converter may use besides its input. Its functions do not depend
 * on `this`, so a context can be spread to override a member.
 */
export interface ConversionContext {
  readonly options: ConvertOptions;
  /** Call signal.throwIfAborted() between pages, slides, sheets and entries. */
  readonly signal: AbortSignal;
  readonly assets: AssetStore;
  readonly budget: InflateBudget;
  /** fraction is 0 to 1 and is clamped. label is short, user-visible text. */
  readonly progress: (fraction: number, label: string) => void;
  /** Adds a user-visible note. Repeated messages are ignored. */
  readonly note: (message: string) => void;
  /**
   * Converts an archive entry and returns tidied Markdown with footnote ids
   * scoped to that entry. Enforces the nesting limit. Rejects like a Converter.
   */
  readonly convertNested: (source: SourceFile) => Promise<string>;
}

/**
 * Returns Markdown before tidying. Pictures are added to ctx.assets and
 * referenced with ctx.assets.ref. May throw anything; convertFile normalises
 * errors. A catch block must rethrow when ctx.signal is aborted.
 */
export type Converter = (source: SourceFile, ctx: ConversionContext) => Promise<string>;

/* ---------- Conversion API ---------- */

export interface ConversionProgress {
  /** 0 to 1. May go back when a new phase starts. */
  readonly fraction: number;
  readonly label: string;
}

export interface ConvertRequest {
  /** From uniqueBaseName; prefixes asset names. */
  readonly base: string;
  readonly signal: AbortSignal;
  readonly onProgress?: (progress: ConversionProgress) => void;
  /** Called once per distinct note, so notes survive a failed conversion. */
  readonly onNote?: (message: string) => void;
}

export interface ConversionResult {
  readonly markdown: string;
  readonly assets: readonly Asset[];
  /** All notes, including those already sent to onNote. */
  readonly notes: readonly string[];
  readonly durationMs: number;
}

/* ---------- Errors ---------- */

export type ConversionErrorCode =
  | 'aborted'
  | 'empty'
  | 'password'
  | 'damaged'
  | 'unreadable'
  | 'too-large'
  | 'archive-limit'
  | 'library-load'
  | 'invalid-json'
  | 'unknown';

/** The only error convertFile rejects with. message is safe to show to users. */
export class ConversionError extends Error {
  readonly code: ConversionErrorCode;

  constructor(code: ConversionErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'ConversionError';
    this.code = code;
  }
}

export function isConversionError(error: unknown): error is ConversionError {
  return error instanceof ConversionError;
}

/* ---------- Export and preview ---------- */

export interface ExportEntry {
  /** File name in the ZIP, without ".md". */
  readonly base: string;
  /** Current text, including the user's edits. */
  readonly markdown: string;
  readonly assets: readonly Asset[];
}

export interface OutputSize {
  readonly markdownBytes: number;
  /** Zero for "embed" (counted in markdownBytes) and "none". */
  readonly pictureBytes: number;
  readonly pictureCount: number;
}

declare const sanitizedHtml: unique symbol;

/** HTML that passed through DOMPurify. Only renderPreview may create it. */
export type SanitizedHtml = string & { readonly [sanitizedHtml]: true };

/* ---------- File records (UI state) ---------- */

interface FileRecordBase {
  readonly id: string;
  readonly name: string;
  /** Original size in bytes. */
  readonly size: number;
  /** Unique among current records; used for asset and download names. */
  readonly base: string;
  /** Kept so the file can be converted again. The sample is a File too. */
  readonly file: File;
  readonly isSample: boolean;
  readonly notes: readonly string[];
}

export interface QueuedFile extends FileRecordBase {
  readonly status: 'queued';
}

export interface WorkingFile extends FileRecordBase {
  readonly status: 'working';
  readonly progress: ConversionProgress;
}

export interface DoneFile extends FileRecordBase {
  readonly status: 'done';
  readonly result: ConversionResult;
  /** Editable text; starts as result.markdown. Use this for preview and export. */
  readonly markdown: string;
}

export interface FailedFile extends FileRecordBase {
  readonly status: 'error';
  readonly error: ConversionError;
}

export interface StoppedFile extends FileRecordBase {
  readonly status: 'stopped';
}

export type FileRecord = QueuedFile | WorkingFile | DoneFile | FailedFile | StoppedFile;

export type FileStatus = FileRecord['status'];
