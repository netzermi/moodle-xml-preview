// @ts-check
const vscode = require('vscode');
const path = require('path');

/** @type {vscode.WebviewPanel | undefined} */
let panel;
/** @type {vscode.TextDocument | undefined} */
let currentDoc;
/** @type {NodeJS.Timeout | undefined} */
let timer;
/** @type {vscode.ExtensionContext} */
let ctx;

function isXml(doc) {
  return !!doc && (doc.languageId === 'xml' || /\.xml$/i.test(doc.fileName));
}

/** @param {vscode.ExtensionContext} context */
function activate(context) {
  ctx = context;

  const show = (toSide) => async (uri) => {
    let doc;
    if (uri instanceof vscode.Uri) {
      doc = await vscode.workspace.openTextDocument(uri);
    } else {
      doc = vscode.window.activeTextEditor?.document;
    }
    if (!doc) {
      vscode.window.showWarningMessage('Moodle XML: Keine Datei geöffnet.');
      return;
    }
    openPreview(doc, toSide);
  };

  context.subscriptions.push(
    vscode.commands.registerCommand('moodleXml.showPreview', show(false)),
    vscode.commands.registerCommand('moodleXml.showPreviewToSide', show(true)),
    vscode.workspace.onDidChangeTextDocument((e) => {
      if (panel && currentDoc && e.document === currentDoc) scheduleUpdate();
    }),
    vscode.window.onDidChangeActiveTextEditor((ed) => {
      if (panel && ed && isXml(ed.document) && ed.document !== currentDoc) {
        currentDoc = ed.document;
        update();
      }
    }),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (panel && e.affectsConfiguration('moodleXmlPreview')) update(true);
    })
  );
}

/**
 * @param {vscode.TextDocument} doc
 * @param {boolean} toSide
 */
function openPreview(doc, toSide) {
  currentDoc = doc;
  const column = toSide ? vscode.ViewColumn.Beside : vscode.ViewColumn.Active;

  if (panel) {
    panel.reveal(column, true);
    update();
    return;
  }

  panel = vscode.window.createWebviewPanel(
    'moodleXmlPreview',
    'Moodle-Vorschau',
    { viewColumn: column, preserveFocus: true },
    {
      enableScripts: true,
      retainContextWhenHidden: true,
      localResourceRoots: resourceRoots(doc),
    }
  );
  panel.iconPath = vscode.Uri.joinPath(ctx.extensionUri, 'images', 'icon.png');
  panel.webview.html = getHtml(panel.webview);

  panel.webview.onDidReceiveMessage(async (msg) => {
    if (msg.type === 'ready') update(true);
    if (msg.type === 'reveal' && currentDoc && typeof msg.line === 'number') revealLine(currentDoc, msg.line);
  });

  panel.onDidDispose(() => {
    panel = undefined;
    currentDoc = undefined;
  });
}

function resourceRoots(doc) {
  const roots = [vscode.Uri.joinPath(ctx.extensionUri, 'media')];
  for (const f of vscode.workspace.workspaceFolders || []) roots.push(f.uri);
  if (doc && doc.uri.scheme === 'file') roots.push(vscode.Uri.file(path.dirname(doc.uri.fsPath)));
  return roots;
}

function scheduleUpdate() {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => update(), 250);
}

/** @param {boolean} [withConfig] */
function update(withConfig) {
  if (!panel || !currentDoc) return;
  const doc = currentDoc;
  const fileName = path.basename(doc.fileName);
  panel.title = `Vorschau: ${fileName}`;
  panel.webview.options = { enableScripts: true, localResourceRoots: resourceRoots(doc) };

  let baseUri = '';
  if (doc.uri.scheme === 'file') {
    baseUri = panel.webview.asWebviewUri(vscode.Uri.file(path.dirname(doc.uri.fsPath))).toString();
  }

  const cfg = vscode.workspace.getConfiguration('moodleXmlPreview');
  /** @type {any} */
  const msg = { type: 'update', text: doc.getText(), fileName, baseUri };
  if (withConfig) {
    msg.config = {
      showAnswers: cfg.get('showAnswers', true),
      showFeedback: cfg.get('showFeedback', true),
    };
  }
  panel.webview.postMessage(msg);
}

/**
 * @param {vscode.TextDocument} doc
 * @param {number} line
 */
async function revealLine(doc, line) {
  const visible = vscode.window.visibleTextEditors.find((e) => e.document === doc);
  const editor = await vscode.window.showTextDocument(doc, {
    viewColumn: visible ? visible.viewColumn : vscode.ViewColumn.One,
    preserveFocus: false,
  });
  const pos = new vscode.Position(line, 0);
  editor.selection = new vscode.Selection(pos, pos);
  editor.revealRange(new vscode.Range(pos, pos), vscode.TextEditorRevealType.AtTop);
}

/** @param {vscode.Webview} webview */
function getHtml(webview) {
  const nonce = Array.from({ length: 32 }, () =>
    'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'.charAt(Math.floor(Math.random() * 62))
  ).join('');
  const media = (f) => webview.asWebviewUri(vscode.Uri.joinPath(ctx.extensionUri, 'media', f));

  return `<!DOCTYPE html>
<html lang="de">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${webview.cspSource} https: http: data:; media-src ${webview.cspSource} https: data:; style-src ${webview.cspSource} 'unsafe-inline'; font-src ${webview.cspSource}; script-src 'nonce-${nonce}';">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<link rel="stylesheet" href="${media('preview.css')}">
<title>Moodle-Vorschau</title>
</head>
<body>
<div id="root"><p class="empty">Lade Vorschau …</p></div>
<script nonce="${nonce}" src="${media('preview.js')}"></script>
</body>
</html>`;
}

function deactivate() {}

module.exports = { activate, deactivate };
