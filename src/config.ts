import * as vscode from 'vscode';

export type TranslationProvider = 'libre' | 'google' | 'deepl';

export class Config {
  static get workspace() {
    return vscode.ConfigurationTarget.Workspace;
  }
  static get value() {
    return vscode.workspace.getConfiguration('flutter-arb-manager');
  }
  static get root() {
    return vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? '';
  }
  static get directory() {
    return this.value.get<string>('directory', '');
  }
  static get current() {
    return this.value.get<string>('current', 'en');
  }
  static get locales() {
    return this.value.get<string[]>('locales', []);
  }
  static get translationProvider(): TranslationProvider {
    return this.value.get<TranslationProvider>('translationProvider', 'google');
  }
  static get libreTranslateUrl(): string {
    return this.value.get<string>('libreTranslateUrl', 'https://libretranslate.com');
  }
  static get deeplApiKey(): string {
    return this.value.get<string>('deeplApiKey', '');
  }
  static setDirectory(dir: string) {
    return this.value.update('directory', dir, this.workspace);
  }
  static setCurrent(locale: string) {
    return this.value.update('current', locale, this.workspace);
  }
  static setLocales(locales: string[]) {
    return this.value.update('locales', locales, this.workspace);
  }
}
