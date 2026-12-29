/** MIME types, viewable picture types and code languages. Maps, so no prototype keys. */

export const MIME: ReadonlyMap<string, string> = new Map(
  Object.entries({
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    jpe: 'image/jpeg',
    jfif: 'image/jpeg',
    gif: 'image/gif',
    webp: 'image/webp',
    bmp: 'image/bmp',
    svg: 'image/svg+xml',
    ico: 'image/x-icon',
    avif: 'image/avif',
    tif: 'image/tiff',
    tiff: 'image/tiff',
    emf: 'image/emf',
    wmf: 'image/wmf',
    heic: 'image/heic',
  }),
);

export const EXT_OF: ReadonlyMap<string, string> = new Map(
  Object.entries({
    'image/png': 'png',
    'image/jpeg': 'jpg',
    'image/jpg': 'jpg',
    'image/gif': 'gif',
    'image/webp': 'webp',
    'image/bmp': 'bmp',
    'image/svg+xml': 'svg',
    'image/x-icon': 'ico',
    'image/avif': 'avif',
    'image/tiff': 'tif',
    'image/emf': 'emf',
    'image/x-emf': 'emf',
    'image/wmf': 'wmf',
    'image/x-wmf': 'wmf',
  }),
);

export const VIEW: ReadonlySet<string> = new Set(
  'png jpg jpeg gif webp bmp svg ico avif'.split(' '),
);

export const isViewable = (ext: string): boolean => VIEW.has(ext.toLowerCase());

export const CODE: ReadonlyMap<string, string> = new Map(
  Object.entries({
    js: 'javascript', mjs: 'javascript', cjs: 'javascript', jsx: 'jsx', ts: 'typescript',
    tsx: 'tsx', py: 'python', r: 'r', java: 'java', c: 'c', h: 'c', cpp: 'cpp', cc: 'cpp',
    hpp: 'cpp', cs: 'csharp', go: 'go', rs: 'rust', rb: 'ruby', php: 'php', swift: 'swift',
    kt: 'kotlin', scala: 'scala', sh: 'bash', bash: 'bash', zsh: 'bash', ps1: 'powershell',
    bat: 'batch', cmd: 'batch', sql: 'sql', css: 'css', scss: 'scss', less: 'less', xml: 'xml',
    yaml: 'yaml', yml: 'yaml', toml: 'toml', ini: 'ini', cfg: 'ini', conf: 'ini', env: 'ini',
    tex: 'latex', bib: 'bibtex', m: 'matlab', lua: 'lua', pl: 'perl', dart: 'dart', vue: 'vue',
    svelte: 'svelte', dockerfile: 'dockerfile', makefile: 'makefile', gradle: 'groovy',
    vb: 'vbnet', vbs: 'vbnet', f90: 'fortran', asm: 'asm', jl: 'julia', ex: 'elixir',
    hs: 'haskell', graphql: 'graphql', proto: 'protobuf', tf: 'hcl',
  }),
);
