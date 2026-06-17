import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { Config } from './config';
import * as cp from 'child_process';
import { ArbPanelProvider } from './panel/arbPanelProvider';

function isFlutterProject(): boolean {
  const folder = vscode.workspace.workspaceFolders?.[0];
  if (!folder) { return false; }

  const pubspecPath = path.join(folder.uri.fsPath, 'pubspec.yaml');
  if (!fs.existsSync(pubspecPath)) { return false; }

  const content = fs.readFileSync(pubspecPath, 'utf8');
  return /^\s{2}flutter:\s/m.test(content);
}

async function createMissingArbFiles(dir: string): Promise<void> {
  const files = await vscode.workspace.findFiles(`${dir}/**/*.arb`);
  if (files.length === 0) { return; }

  const allLocales = [...new Set([Config.current, ...Config.locales].filter(Boolean))];
  const pattern = detectArbPattern(files);
  if (!pattern) { return; }

  const existing = new Set(files.map((f) => {
    const base = path.basename(f.fsPath, '.arb');
    const parts = base.split('_');
    return parts.length > 1 ? parts[parts.length - 1] : base;
  }));

  for (const locale of allLocales) {
    if (existing.has(locale)) { continue; }
    const filePath = path.join(path.dirname(files[0].fsPath), `${pattern}_${locale}.arb`);
    const content = JSON.stringify({ '@@locale': locale }, null, 2);
    fs.writeFileSync(filePath, content, 'utf8');
  }
}

function detectArbPattern(files: vscode.Uri[]): string | null {
  const bases = files.map((f) => {
    const base = path.basename(f.fsPath, '.arb');
    return base.replace(/_[^_]+$/, '');
  });
  const unique = [...new Set(bases)];
  return unique.length === 1 ? unique[0] : null;
}

function extractLocalesFromFiles(files: vscode.Uri[]): string[] {
  const locales = files.map((f) => {
    const base = path.basename(f.fsPath, '.arb');
    const parts = base.split('_');
    return parts.length > 1 ? parts[parts.length - 1] : base;
  });
  return [...new Set(locales)].sort();
}

async function promptLocales(): Promise<string[] | undefined> {
  const files = await vscode.workspace.findFiles('**/*.arb');
  const detected = extractLocalesFromFiles(files);
  if (detected.length === 0) {
    vscode.window.showInformationMessage('No .arb files found in workspace.');
    return undefined;
  }
  const items = detected.map((l) => ({
    description: '',
    picked: false,
    label: l,
  }));
  const picked = await vscode.window.showQuickPick(items, {
    placeHolder: 'Select supported languages from detected locales',
    title: 'Supported Languages',
    canPickMany: true,
  });
  if (!picked || picked.length === 0) { return undefined; }
  return picked.map((p) => p.label);
}

async function promptcurrent(locales: string[]): Promise<string | undefined> {
  const items = locales.map((l) => ({ label: l, description: '' }));
  const pick = await vscode.window.showQuickPick(items, {
    placeHolder: 'Select source language',
    title: 'Source Language',
  });
  return pick?.label;
}

async function runSetup(): Promise<void> {
  if (!Config.directory) { return; }
  if (Config.locales.length === 0) { return; }

  await createMissingArbFiles(Config.directory);
  vscode.commands.executeCommand('workbench.view.extension.flutter-arb-manager');
}

export async function activate(context: vscode.ExtensionContext) {
  const isFlutter = isFlutterProject();
  await vscode.commands.executeCommand('setContext', 'flutter-arb-manager:isFlutterProject', isFlutter);
  if (!isFlutter) { return; }

  const provider = new ArbPanelProvider(context.extensionUri);
  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider(ArbPanelProvider.viewType, provider)
  );
  context.subscriptions.push(
    vscode.commands.registerCommand('flutter-arb-manager.addKey', () => {
      provider.addKey();
    })
  );
  context.subscriptions.push(
    vscode.commands.registerCommand('flutter-arb-manager.search', () => {
      provider.search();
    })
  );
  context.subscriptions.push(
    vscode.commands.registerCommand('flutter-arb-manager.sync', () => {
      vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: 'Running flutter gen-l10n…' }, () => {
        return new Promise<void>((resolve) => {
          cp.exec('flutter gen-l10n', { cwd: vscode.workspace.workspaceFolders?.[0]?.uri.fsPath }, (err) => {
            if (err) {
              vscode.window.showErrorMessage('flutter gen-l10n failed');
            } else {
              vscode.window.showInformationMessage('flutter gen-l10n completed');
            }
            resolve();
          });
        });
      });
    })
  );
  context.subscriptions.push(
    vscode.commands.registerCommand('flutter-arb-manager.setDirectory', async () => {
      const files = await vscode.workspace.findFiles('**/*.arb');
      const dirs = new Set(files.map((f) => path.relative(Config.root, path.dirname(f.fsPath))));
      const items = [...dirs].sort().map((d) => ({ label: d || '.', description: '' }));
      items.push({
        label: '$(folder) Specify path...',
        description: 'Manually type the directory path'
      });
      const pick = await vscode.window.showQuickPick(items, {
        placeHolder: 'Choose a directory that contains .arb files',
        title: 'Select ARB directory',
      });

      let dir: string | undefined;
      if (pick?.label === '$(folder) Specify path...') {
        dir = await vscode.window.showInputBox({
          prompt: 'Enter the path to your .arb folder (relative to workspace root)',
          placeHolder: 'e.g. lib/l10n',
          title: 'ARB Directory',
        });
      } else if (pick) {
        dir = pick.label;
      }
      if (dir !== undefined) {
        await Config.setDirectory(dir);

        const dirFiles = await vscode.workspace.findFiles(`${dir}/**/*.arb`);
        const detected = extractLocalesFromFiles(dirFiles);
        if (detected.length > 0) {
          await Config.setLocales(detected);
          const current = await promptcurrent(detected);
          if (current) {
            await Config.setCurrent(current);
          }
        }
        await createMissingArbFiles(dir);
        vscode.commands.executeCommand('workbench.view.extension.flutter-arb-manager');
      }
    })
  );
  context.subscriptions.push(
    vscode.commands.registerCommand('flutter-arb-manager.setLocales', async () => {
      const picked = await promptLocales();
      if (picked) {
        await Config.setLocales(picked);
        if (Config.directory) {
          await createMissingArbFiles(Config.directory);
        }
      }
    })
  );
  context.subscriptions.push(
    vscode.commands.registerCommand('flutter-arb-manager.setCurrent', async () => {
      if (Config.locales.length === 0) {
        vscode.window.showInformationMessage('Set supported languages first.');
        return;
      }
      const picked = await promptcurrent(Config.locales);
      if (picked) {
        await Config.setCurrent(picked);
      }
    })
  );
  runSetup();
}

export function deactivate() { }
