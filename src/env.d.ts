/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/client" />

declare const __PDFJS_VERSION__: string;

declare module 'turndown-plugin-gfm' {
  import type TurndownService from 'turndown';
  export const gfm: TurndownService.Plugin;
  export const tables: TurndownService.Plugin;
  export const strikethrough: TurndownService.Plugin;
  export const taskListItems: TurndownService.Plugin;
}
