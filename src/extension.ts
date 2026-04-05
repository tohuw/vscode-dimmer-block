import * as vscode from 'vscode';

let enabled = false;
let opacity = 50;
let delay = 0;
let context = 0;
let commandScope = true;

let dimDecoration: vscode.TextEditorDecorationType | undefined;
let normalDecoration: vscode.TextEditorDecorationType | undefined;
let delayTimer: ReturnType<typeof setTimeout> | undefined;

export function activate(ctx: vscode.ExtensionContext) {
	const configRegistration = vscode.workspace.onDidChangeConfiguration(initialize);
	const selectionRegistration = vscode.window.onDidChangeTextEditorSelection(
		(e) => scheduleUpdate(e.textEditor)
	);
	const editorChangeRegistration = vscode.window.onDidChangeActiveTextEditor(
		(editor) => { if (editor) scheduleUpdate(editor); }
	);
	const toggleRegistration = vscode.commands.registerCommand('dimmer.ToggleDimmer', () => {
		vscode.workspace.getConfiguration('dimmer').update('enabled', !enabled, commandScope);
	});

	initialize();
	ctx.subscriptions.push(configRegistration, selectionRegistration, editorChangeRegistration, toggleRegistration);
}

export function deactivate() {
	resetAllDecorations();
}

function initialize() {
	resetAllDecorations();
	readConfig();
	createDecorations();
	applyToAllEditors();
}

function readConfig() {
	const config = vscode.workspace.getConfiguration('dimmer');
	enabled = config.get('enabled', false);
	commandScope = config.get('toggleDimmerCommandScope', 'user') === 'user';
	opacity = config.get('opacity', 50);
	context = config.get('context', 0);
	delay = Math.max(config.get('delay', 0), 0);
}

function createDecorations() {
	dimDecoration?.dispose();
	normalDecoration?.dispose();
	dimDecoration = vscode.window.createTextEditorDecorationType({
		textDecoration: `none; opacity: ${opacity / 100}`
	});
	normalDecoration = vscode.window.createTextEditorDecorationType({
		textDecoration: 'none; opacity: 1'
	});
}

function resetAllDecorations() {
	for (const editor of vscode.window.visibleTextEditors) {
		if (dimDecoration) editor.setDecorations(dimDecoration, []);
		if (normalDecoration) editor.setDecorations(normalDecoration, []);
	}
}

function applyToAllEditors() {
	if (!enabled) return;
	for (const editor of vscode.window.visibleTextEditors) {
		applyDimming(editor);
	}
}

function scheduleUpdate(editor: vscode.TextEditor) {
	if (!enabled) return;
	if (delayTimer) clearTimeout(delayTimer);
	if (delay > 0) {
		delayTimer = setTimeout(() => applyDimming(editor), delay);
	} else {
		applyDimming(editor);
	}
}

function applyDimming(editor: vscode.TextEditor) {
	if (!dimDecoration || !normalDecoration) return;

	const doc = editor.document;
	const cursorLine = editor.selection.active.line;

	// Find the boundaries of the current block.
	// For markdown/plaintext: paragraph = blank-line-separated block.
	// For code: use indentation-based block detection.
	const isProseLanguage = ['markdown', 'plaintext', 'mdx', 'latex', 'restructuredtext'].includes(doc.languageId);

	let blockTop: number;
	let blockBot: number;

	if (isProseLanguage) {
		({ top: blockTop, bottom: blockBot } = findParagraphBounds(doc, cursorLine));
	} else {
		({ top: blockTop, bottom: blockBot } = findIndentBlock(doc, cursorLine));
	}

	// Apply context lines
	if (context > 0) {
		blockTop = Math.max(0, blockTop - context);
		blockBot = Math.min(doc.lineCount - 1, blockBot + context);
	}

	// Build dim ranges (everything outside the block)
	const dimRanges: vscode.Range[] = [];
	if (blockTop > 0) {
		dimRanges.push(new vscode.Range(0, 0, blockTop - 1, Number.MAX_VALUE));
	}
	if (blockBot < doc.lineCount - 1) {
		dimRanges.push(new vscode.Range(blockBot + 1, 0, doc.lineCount - 1, Number.MAX_VALUE));
	}

	// Highlight the current block explicitly to override any dim
	const highlightRange = new vscode.Range(blockTop, 0, blockBot, Number.MAX_VALUE);

	editor.setDecorations(dimDecoration, dimRanges);
	editor.setDecorations(normalDecoration, [highlightRange]);
}

/** Find paragraph boundaries by looking for blank lines */
function findParagraphBounds(doc: vscode.TextDocument, line: number): { top: number; bottom: number } {
	let top = line;
	while (top > 0 && !doc.lineAt(top - 1).isEmptyOrWhitespace) {
		top--;
	}

	let bottom = line;
	while (bottom < doc.lineCount - 1 && !doc.lineAt(bottom + 1).isEmptyOrWhitespace) {
		bottom++;
	}

	return { top, bottom };
}

/** Find code block boundaries using indentation level */
function findIndentBlock(doc: vscode.TextDocument, line: number): { top: number; bottom: number } {
	const currentLine = doc.lineAt(line);

	// If on a blank line, just return that line
	if (currentLine.isEmptyOrWhitespace) {
		return { top: line, bottom: line };
	}

	const baseIndent = currentLine.firstNonWhitespaceCharacterIndex;

	// Walk up to find the block start
	let top = line;
	while (top > 0) {
		const prev = doc.lineAt(top - 1);
		if (prev.isEmptyOrWhitespace) break;
		if (prev.firstNonWhitespaceCharacterIndex < baseIndent) {
			// Include the parent line that starts the block
			top--;
			break;
		}
		top--;
	}

	// Walk down to find the block end
	let bottom = line;
	while (bottom < doc.lineCount - 1) {
		const next = doc.lineAt(bottom + 1);
		if (next.isEmptyOrWhitespace) break;
		if (next.firstNonWhitespaceCharacterIndex < baseIndent) break;
		bottom++;
	}

	return { top, bottom };
}
