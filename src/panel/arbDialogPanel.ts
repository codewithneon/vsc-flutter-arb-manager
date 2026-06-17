import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { Config } from '../config';
import { createTranslator, type TranslatorOptions } from '../translator';
import * as Handlebars from 'handlebars';

const dialogTemplate = Handlebars.compile(
  fs.readFileSync(path.join(__dirname, '../../src/panel/templates/dialog.hbs'), 'utf8')
);

type SaveHandler = (key: string, values: Record<string, string>, description: string) => Promise<void>;

type FieldType = {
  placeholder: string;
  locale: string;
  label: string;
  value: string;
}
type PanelType = {
  key: string;
  icon: string;
  title: string;
  showKey: boolean;
  description: string;
  fields: FieldType[];
}
export class ArbDialogPanel {
  constructor(private _onSave: SaveHandler) { }

  async showAdd() {
    const locales = await this._getOrderedLocales();
    if (locales.length === 0) { return; }

    this._open({
      key: '',
      icon: 'add',
      showKey: true,
      description: '',
      title: 'Add Translation',
      fields: locales.map((l) => ({
        placeholder: `Translation for ${l}`,
        value: '',
        locale: l,
        label: l,
      })),
    });
  }

  async showEdit(key: string, currentValues: Record<string, string>, currentDesc: string) {
    const locales = await this._getOrderedLocales();
    if (locales.length === 0) { return; }

    this._open({
      key,
      title: key,
      icon: 'edit',
      showKey: false,
      description: currentDesc,
      fields: locales.map((l) => ({
        placeholder: `Translation for ${l}`,
        value: currentValues[l] ?? '',
        locale: l,
        label: l,
      })),
    });
  }

  private _open(data: PanelType) {
    const opt = { enableScripts: true };
    const type = 'flutter-arb-manager.dialog';
    const panel = vscode.window.createWebviewPanel(type, data.title, vscode.ViewColumn.Active, opt);
    panel.iconPath = new vscode.ThemeIcon(data.icon);
    panel.webview.html = dialogTemplate(data);
    panel.webview.onDidReceiveMessage(async (msg) => {
      if (msg.type === 'save') {
        await this._onSave(msg.key, msg.values, msg.description);
        panel.dispose();
      } else if (msg.type === 'cancel') {
        panel.dispose();
      } else if (msg.type === 'translate') {
        try {
          const provider = Config.translationProvider;
          const opts: TranslatorOptions = {};
          if (provider === 'libre') {opts.libreUrl = Config.libreTranslateUrl;}
          if (provider === 'deepl') {opts.deeplApiKey = Config.deeplApiKey;}
          const translator = createTranslator(provider, opts);
          const results: Record<string, string> = {};
          for (const target of msg.targetLocales) {
            try {
              results[target] = await translator.translate(msg.text, msg.sourceLocale, target);
            } catch (e) {
              results[target] = '';
              vscode.window.showErrorMessage(`Translation failed (${msg.sourceLocale} → ${target}): ${e instanceof Error ? e.message : String(e)}`);
            }
          }
          panel.webview.postMessage({ type: 'translateResult', results });
        } catch (e) {
          vscode.window.showErrorMessage(`Translation error: ${e instanceof Error ? e.message : String(e)}`);
        }
      } else if (msg.type === 'pickTag') {
        const dir = Config.directory;
        if (!dir) { return; }
        const files = await vscode.workspace.findFiles(`${dir}/**/*.arb`);
        const allTags = new Set<string>();
        for (const f of files) {
          try {
            const content = fs.readFileSync(f.fsPath, 'utf8');
            const json = JSON.parse(content);
            for (const key of Object.keys(json)) {
              if (!key.startsWith('@')) { continue; }
              const desc = json[key]?.description;
              if (desc) {
                desc.split(',').map((t: string) => t.trim()).filter(Boolean).forEach((t: string) => allTags.add(t));
              }
            }
          } catch { /* skip */ }
        }
        const picked = await vscode.window.showQuickPick([...allTags].sort(), { placeHolder: 'Search tags…' });
        if (picked) {
          panel.webview.postMessage({ type: 'setDesc', value: picked });
        }
      }
    });
  }

  private async _getOrderedLocales(): Promise<string[]> {
    const dir = Config.directory;
    if (!dir) { return []; }
    const files = await vscode.workspace.findFiles(`${dir}/**/*.arb`);
    if (files.length === 0) { return []; }
    const seen = new Set<string>();
    for (const f of files) {
      try {
        const content = fs.readFileSync(f.fsPath, 'utf8');
        const json = JSON.parse(content);
        if (json['@@locale']) { seen.add(json['@@locale']); }
      } catch { /* skip */ }
    }
    if (seen.size === 0) { return []; }
    const sorted = [...seen].sort();
    let current = Config.current;
    if (!current || !seen.has(current)) { current = sorted[0]; }
    return [current, ...sorted.filter((l) => l !== current)];
  }
}
