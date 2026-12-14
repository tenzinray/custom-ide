/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { $, append } from '../../../../../base/browser/dom.js';
import { localize } from '../../../../../nls.js';

const hunkHeader = /^@@ -(?<oldStart>\d+)(?:,\d+)? \+(?<newStart>\d+)(?:,\d+)? @@/;

/** Shows the tool's recorded hunks as a unified diff, without reading or reconstructing either file. */
export function renderPiChatToolDiff(parent: HTMLElement, patch: string): void {
	const lines = patch.replace(/\r\n/g, '\n').split('\n');
	if (lines.at(-1) === '') { lines.pop(); }
	const firstHunk = lines.findIndex(line => hunkHeader.test(line));
	const viewport = append(parent, $('.pi-chat-tool-diff', { role: 'region', tabindex: '0', 'aria-label': localize('piChat.editDiff', "Edit diff") }));
	const table = append(viewport, $('table'));
	const body = append(table, $('tbody'));
	let oldLine = 0;
	let newLine = 0;
	for (let i = Math.max(0, firstHunk); i < lines.length; i++) {
		const line = lines[i];
		const header = hunkHeader.exec(line)?.groups;
		if (header) {
			oldLine = Number(header.oldStart);
			newLine = Number(header.newStart);
		}
		const marker = line[0];
		if (header || (marker !== '+' && marker !== '-' && marker !== ' ')) {
			const row = append(body, $(header ? 'tr.pi-chat-diff-hunk' : 'tr.pi-chat-diff-note'));
			append(row, $('td', { colspan: '4' }, line));
			continue;
		}
		const kind = marker === '+' ? 'added' : marker === '-' ? 'removed' : 'context';
		let code = line.slice(1);
		let before: number | undefined;
		let after: number | undefined;
		if (firstHunk >= 0) {
			before = kind === 'added' ? undefined : oldLine++;
			after = kind === 'removed' ? undefined : newLine++;
		} else {
			// Older Pi results store a display diff with one line number per row.
			const numbered = /^\s*(?<number>\d+) (?<code>.*)$/.exec(code)?.groups;
			if (numbered) {
				if (kind === 'added') { after = Number(numbered.number); }
				else { before = Number(numbered.number); }
				code = numbered.code;
			}
		}
		const row = append(body, $(`tr.pi-chat-diff-${kind}`));
		append(row, $('td.pi-chat-diff-number', {}, before === undefined ? '' : String(before)));
		append(row, $('td.pi-chat-diff-number', {}, after === undefined ? '' : String(after)));
		append(row, $('td.pi-chat-diff-marker', {}, kind === 'context' ? '' : marker));
		append(row, $('td.pi-chat-diff-code', {}, code));
	}
}
