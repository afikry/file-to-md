/** Page object for the converter. */
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { expect, type Locator, type Page } from '@playwright/test';
import JSZip from 'jszip';

export const FIXTURES = resolve(import.meta.dirname, '../fixtures');
export const fixture = (name: string) => resolve(FIXTURES, name);

export interface Saved {
  name: string;
  bytes: Buffer;
  text: string;
}

export class App {
  constructor(readonly page: Page) {}

  /** Opens the app and waits for the built-in sample, so the queue is settled. */
  async open(path = './') {
    await this.page.goto(path);
    await this.expectDone('field-trial-notes.html');
  }

  async add(...names: string[]) {
    await this.page.getByTestId('file-input').setInputFiles(names.map(fixture));
  }

  row(name: string): Locator {
    return this.page
      .locator('.queue-item')
      .filter({ has: this.page.getByTitle(name, { exact: true }) });
  }

  async expectStatus(name: string, status: 'Done' | 'Failed' | 'Stopped' | 'Waiting') {
    await expect(this.row(name).locator('.status')).toContainText(status);
  }

  expectDone(name: string) {
    return this.expectStatus(name, 'Done');
  }

  async select(name: string) {
    await this.row(name).locator('.queue-select').click();
  }

  get preview() {
    return this.page.locator('article.md');
  }

  get source() {
    return this.page.getByRole('textbox', { name: 'Markdown source (editable)' });
  }

  tab(name: 'Preview' | 'Markdown' | 'Pictures') {
    return this.page.getByRole('tab', { name: new RegExp(`^${name}`) });
  }

  async markdown(): Promise<string> {
    await this.tab('Markdown').click();
    return this.source.inputValue();
  }

  async pictureMode(label: 'Separate files' | 'Inside the .md' | 'Leave out') {
    const settings = this.page.getByRole('region', { name: 'Settings' });
    if (!(await settings.isVisible())) {
      await this.page.getByRole('button', { name: 'Settings', exact: true }).click();
    }
    await settings.getByRole('radio', { name: label }).check();
  }

  async download(trigger: Locator | (() => Promise<void>)): Promise<Saved> {
    const waiting = this.page.waitForEvent('download');
    await (typeof trigger === 'function' ? trigger() : trigger.click());
    const download = await waiting;
    const bytes = await readFile(await download.path());
    return { name: download.suggestedFilename(), bytes, text: bytes.toString('utf8') };
  }

  button(name: string) {
    return this.page.getByRole('button', { name, exact: true });
  }
}

export async function unzip(saved: Saved) {
  const zip = await JSZip.loadAsync(saved.bytes);
  const names = Object.values(zip.files)
    .filter((f) => !f.dir)
    .map((f) => f.name)
    .sort();
  return { names, text: (name: string) => zip.file(name)!.async('string') };
}
