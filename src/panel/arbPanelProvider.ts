import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { Config } from '../config';
import * as Handlebars from 'handlebars';
import { ArbDialogPanel } from './arbDialogPanel';

const mainTemplate = Handlebars.compile(
  fs.readFileSync(path.join(__dirname, '../../src/panel/templates/main.hbs'), 'utf8')
);
const emptyTemplate = Handlebars.compile(
  fs.readFileSync(path.join(__dirname, '../../src/panel/templates/empty.hbs'), 'utf8')
);
const configTemplate = Handlebars.compile(
  fs.readFileSync(path.join(__dirname, '../../src/panel/templates/config.hbs'), 'utf8')
);

export class ArbPanelProvider implements vscode.WebviewViewProvider {
  public static readonly viewType = 'flutter-arb-manager.arbPanel';
  private _dialogPanel: ArbDialogPanel;
  private _view?: vscode.WebviewView;

  constructor(
    private readonly _extensionUri: vscode.Uri,
  ) {
    this._dialogPanel = new ArbDialogPanel((key, values, desc) => this._onSave(key, values, desc));
  }

  private async _onSave(key: string, values: Record<string, string>, description: string) {
    await this._saveTranslation(key, values, description);
    this._updateView();
  }

  resolveWebviewView(
    webviewView: vscode.WebviewView,
    _context: vscode.WebviewViewResolveContext,
    _token: vscode.CancellationToken,
  ) {
    this._view = webviewView;
    webviewView.webview.options = {
      enableScripts: true,
      localResourceRoots: [this._extensionUri],
    };

    webviewView.webview.onDidReceiveMessage(async (msg) => {
      if (msg.type === 'setDirectory') {
        await vscode.commands.executeCommand('flutter-arb-manager.setDirectory');
        this._updateView();
      } else if (msg.type === 'editTranslation') {
        await this._dialogPanel.showEdit(msg.key, msg.values, msg.description);
      } else if (msg.type === 'confirmDeleteKey') {
        const answer = await vscode.window.showWarningMessage(
          `Delete translation key "${msg.key}" from all locales?`,
          { modal: true },
          'Delete'
        );
        if (answer === 'Delete') {
          await this._deleteKey(msg.key);
          this._updateView();
        }
      }
    });

    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration('flutter-arb-manager')) {
        this._updateView();
      }
    });
    vscode.workspace.onDidChangeTextDocument((e) => {
      if (e.document.uri.fsPath.endsWith('.arb')) {
        this._updateView();
      }
    });
    const watcher = vscode.workspace.createFileSystemWatcher('**/*.arb');
    watcher.onDidCreate(() => this._updateView());
    watcher.onDidDelete(() => this._updateView());
    watcher.onDidChange(() => this._updateView());

    this._updateView();
  }

  async addKey() {
    await this._dialogPanel.showAdd();
  }

  search() {
    this._view?.webview.postMessage({ type: 'focusSearch' });
  }

  private async _updateView() {
    if (!this._view) { return; }

    const dir = Config.directory;
    if (!dir) {
      this._view.webview.html = configTemplate({});
      return;
    }

    const files = await vscode.workspace.findFiles(`${dir}/**/*.arb`);

    if (files.length === 0) {
      this._view.webview.html = emptyTemplate({});
      return;
    }

    const allData = new Map<string, Map<string, string>>();
    const descriptions = new Map<string, string>();
    const seenLocales = new Set<string>();

    for (const file of files) {
      try {
        const content = fs.readFileSync(file.fsPath, 'utf8');
        const json = JSON.parse(content);
        const locale = json['@@locale'];
        if (!locale) { continue; }

        seenLocales.add(locale);

        for (const key of Object.keys(json)) {
          if (key.startsWith('@')) { continue; }
          if (!allData.has(key)) {
            allData.set(key, new Map());
          }
          allData.get(key)!.set(locale, String(json[key]));

          const meta = json[`@${key}`];
          if (meta?.description && !descriptions.has(key)) {
            descriptions.set(key, meta.description);
          }
        }
      } catch {
        // skip unparseable files
      }
    }

    if (seenLocales.size === 0) {
      this._view.webview.html = emptyTemplate({});
      return;
    }

    const sortedLocales = [...seenLocales].sort();
    let current = Config.current;
    if (!current || !seenLocales.has(current)) {
      current = sortedLocales[0];
      await Config.setCurrent(current);
    }
    const otherLocales = sortedLocales.filter((l) => l !== current);
    const orderedLocales = [current, ...otherLocales];

    const allKeys = [...new Set([...allData.keys()])].sort();

    const rows = allKeys.map((key) => {
      const localeMap = allData.get(key)!;
      const values = orderedLocales.map((loc) => ({
        value: localeMap.get(loc) ?? '',
        missing: !localeMap.has(loc),
      }));
      return {
        key,
        values,
        description: descriptions.get(key) ?? '',
      };
    });

    this._view.webview.html = mainTemplate({
      rows,
      locales: orderedLocales,
      keyCount: allKeys.length,
      localeCount: orderedLocales.length,
    });
  }

  private async _saveTranslation(key: string, values: Record<string, string>, description: string) {
    const dir = Config.directory;
    if (!dir) { return; }

    const files = await vscode.workspace.findFiles(`${dir}/**/*.arb`);

    for (const file of files) {
      try {
        const content = fs.readFileSync(file.fsPath, 'utf8');
        const json = JSON.parse(content);
        const locale = json['@@locale'];
        if (!locale) { continue; }

        if (values[locale] !== undefined) {
          json[key] = values[locale];
        }

        if (description) {
          json[`@${key}`] = { ...(json[`@${key}`] || {}), description };
        } else if (json[`@${key}`]) {
          const meta = { ...json[`@${key}`] };
          delete meta.description;
          if (Object.keys(meta).length === 0) {
            delete json[`@${key}`];
          } else {
            json[`@${key}`] = meta;
          }
        }

        fs.writeFileSync(file.fsPath, JSON.stringify(json, null, 2), 'utf8');
      } catch {
        // skip unparseable files
      }
    }
  }

  private async _deleteKey(key: string) {
    const dir = Config.directory;
    if (!dir) { return; }

    const files = await vscode.workspace.findFiles(`${dir}/**/*.arb`);

    for (const file of files) {
      try {
        const content = fs.readFileSync(file.fsPath, 'utf8');
        const json = JSON.parse(content);

        delete json[key];
        delete json[`@${key}`];

        fs.writeFileSync(file.fsPath, JSON.stringify(json, null, 2), 'utf8');
      } catch {
        // skip unparseable files
      }
    }
  }
}
