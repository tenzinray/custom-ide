/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { $, addDisposableListener, append } from '../../../../../base/browser/dom.js';
import { sanitizeHtml } from '../../../../../base/browser/domSanitize.js';
import { DisposableStore } from '../../../../../base/common/lifecycle.js';
import { escape } from '../../../../../base/common/strings.js';
import { localize } from '../../../../../nls.js';
import { ACTIVE_GROUP } from '../../../../services/editor/common/editorService.js';
import { IWebviewWorkbenchService } from '../../../webviewPanel/browser/webviewWorkbenchService.js';

/** Keeps the preview compact, with a separate scroll region for each Markdown table. */
export function layoutPiChatMarkdownTables(element: HTMLElement, disposables: DisposableStore, openTable?: (table: HTMLTableElement) => void): void {
	// Markdown owns these nodes; there are no construction refs to reuse.
	// eslint-disable-next-line no-restricted-syntax
	for (const table of element.querySelectorAll('table')) {
		const wrapper = $('.pi-chat-markdown-table');
		table.before(wrapper);
		if (openTable) {
			const actions = append(wrapper, $('.pi-chat-table-actions'));
			const button = append(actions, $('button.pi-chat-open-table', { type: 'button' }, localize('piChat.openTable', "Open Table in Editor")));
			disposables.add(addDisposableListener(button, 'click', () => openTable(table)));
		}
		const viewport = append(wrapper, $('.pi-chat-table-viewport', { tabindex: '0', role: 'region', 'aria-label': localize('piChat.markdownTable', "Table") }));
		viewport.append(table);
	}
}

/** Opens an independent, read-only snapshot in a standard workbench editor tab. */
export function openPiChatTableEditor(webviews: IWebviewWorkbenchService, table: HTMLTableElement): void {
	const title = localize('piChat.tableEditorTitle', "Pi Chat Table");
	// Keep text formatting, but do not pass links, image URLs or arbitrary attributes across the editor boundary.
	const content = sanitizeHtml(table.outerHTML, {
		allowedTags: { override: ['table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'strong', 'em', 'del', 'code', 'br'] },
		allowedAttributes: { override: ['align', 'colspan', 'rowspan'] },
	});
	const editor = webviews.openWebview({
		title,
		options: { enableFindWidget: true, tryRestoreScrollPosition: true, disableServiceWorker: true },
		contentOptions: { localResourceRoots: [], allowScripts: false },
		extension: undefined,
	}, 'piChat.table', title, undefined, { group: ACTIVE_GROUP, preserveFocus: false });
	editor.webview.setHtml(`<!doctype html>
<html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>${escape(title)}</title>
<style>
body { padding: 16px; }
table { width: 100%; border-collapse: collapse; }
th, td { padding: 6px 10px; border: 1px solid var(--vscode-panel-border, currentColor); vertical-align: top; }
th { background: var(--vscode-editorWidget-background); }
th:not([align]) { text-align: start; }
</style></head><body>${content}</body></html>`);
}
