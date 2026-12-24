/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { $, append } from '../../../../../base/browser/dom.js';
import { mainWindow } from '../../../../../base/browser/window.js';
import { VSBuffer } from '../../../../../base/common/buffer.js';
import { URI } from '../../../../../base/common/uri.js';
import { toDisposable } from '../../../../../base/common/lifecycle.js';
import { mock } from '../../../../../base/test/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { IMarkdownRendererService } from '../../../../../platform/markdown/browser/markdownRenderer.js';
import { CuratedMedia } from '../../../mediaPreview/common/curatedMedia.js';
import { PiChatConversationBody } from '../../browser/body/PiChatConversationBody.js';
import { PiChatMessageCopy } from '../../browser/body/PiChatMessageCopy.js';
import { InMemoryTestFileService } from '../../../../test/common/workbenchTestServices.js';
import { PiChatSessionLoadService } from '../../browser/PiChatSessionLoadService.js';
import { PiChatMessage } from '../../common/pi-chat-types.js';

suite('PiChatConversationBody', () => {
	const store = ensureNoDisposablesAreLeakedInTestSuite();
	let body: PiChatConversationBody;
	let rendered: string[];
	let openedMedia: CuratedMedia[];

	setup(() => {
		const host = append(mainWindow.document.body, $('div'));
		store.add(toDisposable(() => host.remove()));
		rendered = [];
		openedMedia = [];
		const markdown = new class extends mock<IMarkdownRendererService>() {
			override render({ value }: Parameters<IMarkdownRendererService['render']>[0]) {
				rendered.push(value);
				const element = $('div', {}, value);
				if (value === 'with image') { append(element, $('img')); }
				return { element, dispose() {} };
			}
		}();
		body = store.add(new PiChatConversationBody(host, () => {}, () => {}, markdown, new PiChatMessageCopy(async () => {}), () => {}, () => {}, '/repo', async () => {}, $('div'), undefined, media => openedMedia.push(media)));
	});

	test('preserves prior previews, listening controls and reading history through streaming and saved reload', () => {
		const old: PiChatMessage = { id: 'old', role: 'assistant', kind: 'text', content: 'with image' };
		const user: PiChatMessage = { id: 'live-user', role: 'user', content: 'hello' };
		const reply: PiChatMessage = { id: 'live-reply', role: 'assistant', kind: 'text', content: 'First' };
		body.update([old, user, reply], 3, []);
		const image = body.element.querySelector('img');
		const listen = body.element.querySelectorAll('.pi-chat-listen')[1];
		const next = { ...reply, content: 'First second' };
		const tool: PiChatMessage = { id: 'tool', role: 'assistant', kind: 'tool', toolName: 'bash', input: 'printf hello', state: 'running' };
		body.update([old, user, next, tool], 3, []);
		const details = body.element.querySelector('details')!;
		details.open = true;
		const done = { ...tool, state: 'completed' as const, output: 'hello' };
		const saved = [{ ...old }, { ...user, id: 'user' }, { ...next, id: 'reply' }, done];
		body.adoptSavedMessages([old, user, next, done], saved, 1);
		body.update(saved, 3, []);
		assert.deepStrictEqual({ sameImage: body.element.querySelector('img') === image, sameListen: body.element.querySelectorAll('.pi-chat-listen')[1] === listen, opened: body.element.querySelector('details')?.open, rendered }, {
			sameImage: true, sameListen: true, opened: true, rendered: ['with image', 'First', 'First second'],
		});
	});

	test('opens ordered media after the assistant closes the fence, not before', () => {
		const payload: CuratedMedia = { kind: 'image', files: [{ path: URI.file('/repo/b.png').fsPath, text: 'Look at the framing' }, URI.file('/repo/a.png').fsPath], title: 'Compare these', text: 'Notes\nSecond line' };
		const response: PiChatMessage = { id: 'gallery', role: 'assistant', kind: 'text', content: `Here are the images.\n\n\`\`\`pide-media\n${JSON.stringify(payload)}` };
		body.update([response], 1, []);
		const premature = !!body.element.querySelector('.pi-chat-open-media');
		body.update([{ ...response, content: `${response.content}\n\`\`\`\n\nDone.` }], 1, []);
		body.element.querySelector<HTMLButtonElement>('.pi-chat-open-media')?.click();
		assert.deepStrictEqual({ premature, openedMedia, surroundingText: rendered.slice(-2).map(text => text.trim()) }, { premature: false, openedMedia: [payload], surroundingText: ['Here are the images.', 'Done.'] });
	});

	test('passes an optional start position through a single-track audio multi view', () => {
		const path = URI.file('/repo/track.wav').fsPath;
		const blocks = [92.009, -1, '92.009'].map(startAt => `\`\`\`pide-media\n${JSON.stringify({ kind: 'audio', files: [{ path, startAt }] })}\n\`\`\``);
		body.update([{ id: 'cue', role: 'assistant', kind: 'text', content: blocks.join('\n\n') }], 1, []);
		const buttons = body.element.querySelectorAll<HTMLButtonElement>('.pi-chat-open-media');
		buttons[0]?.click();
		assert.deepStrictEqual([buttons.length, openedMedia[0]?.files], [1, [{ path, startAt: 92.009 }]]);
	});

	test('passes background tracks and cues separately to the audio gallery', () => {
		const payload: CuratedMedia = { kind: 'audio', background: [URI.file('/repo/pad.wav').fsPath], files: [URI.file('/repo/cue.wav').fsPath] };
		const blocks = [payload, { ...payload, selection: 'position' }].map(media => `\`\`\`pide-media\n${JSON.stringify(media)}\n\`\`\``);
		body.update([{ id: 'mix', role: 'assistant', kind: 'text', content: blocks.join('\n\n') }], 1, []);
		const buttons = body.element.querySelectorAll<HTMLButtonElement>('.pi-chat-open-media');
		buttons[0]?.click();
		assert.deepStrictEqual([buttons.length, openedMedia[0]?.background, openedMedia[0]?.files], [1, payload.background, payload.files]);
	});

	test('loads complete command and edit details from saved Pi JSONL', async () => {
		const service = store.add(new InMemoryTestFileService());
		const sessionFile = URI.file('/repo/history.jsonl');
		const command = `printf '${'x'.repeat(1500)}'`;
		const diff = '@@\n-old\n+new';
		const history = [
			{ id: 'a', type: 'message', message: { role: 'assistant', content: [
				{ type: 'toolCall', name: 'bash', id: 'cmd', arguments: { command } },
				{ type: 'toolCall', name: 'edit', id: 'edit', arguments: { path: 'file.ts' } },
			] } },
			{ id: 'b', parentId: 'a', type: 'message', message: { role: 'toolResult', toolCallId: 'cmd', content: 'x'.repeat(4100) } },
			{ id: 'c', parentId: 'b', type: 'message', message: { role: 'toolResult', toolCallId: 'edit', content: 'Successfully replaced 1 block.', details: { patch: diff } } },
		];
		await service.writeFile(sessionFile, VSBuffer.fromString(history.map(entry => JSON.stringify(entry)).join('\n')));
		const { messages } = await new PiChatSessionLoadService(service).loadSession({ id: 'session', sessionFile, repoPath: '/repo', repoName: 'repo', lastMessageAt: '' });
		assert.deepStrictEqual(messages.map(message => message.role === 'assistant' && message.kind === 'tool' && [message.input, message.output?.length, message.diff]), [[command, 4100, undefined], ['file.ts', 30, diff]]);
	});

	test('shows attachment basenames and separates command output from numbered edit hunks', () => {
		const command = `printf '${'x'.repeat(1500)}'`;
		body.update([
			{ id: 'user', role: 'user', content: 'see [image.png](file:///repo/assets/image.png)' },
			{ id: 'command', role: 'assistant', kind: 'tool', toolName: 'bash', input: command, output: 'command output', state: 'completed' },
			{ id: 'edit', role: 'assistant', kind: 'tool', toolName: 'edit', input: 'src/file.ts', output: 'Successfully replaced 2 blocks.', diff: '--- src/file.ts\n+++ src/file.ts\n@@ -8,2 +8,3 @@\n \tbefore\n-\told\n+\tnew\n+\t<img>\n@@ -40 +41,0 @@\n-gone\n\\ No newline at end of file\n', state: 'completed' },
		], 3, []);
		const diff = body.element.querySelector('.pi-chat-tool-diff')!;
		assert.deepStrictEqual({
			attachment: body.element.querySelector('a[data-pi-attachment]')?.textContent,
			sections: [...body.element.querySelectorAll('details pre')].map(pre => pre.textContent),
			rows: [...diff.querySelectorAll('tr')].map(row => [row.className, ...[...row.cells].map(cell => cell.textContent)]),
			imageElements: diff.querySelectorAll('img').length,
		}, {
			attachment: 'image.png', sections: [command, 'command output', 'Successfully replaced 2 blocks.'],
			rows: [
				['pi-chat-diff-hunk', '@@ -8,2 +8,3 @@'],
				['pi-chat-diff-context', '8', '8', '', '\tbefore'],
				['pi-chat-diff-removed', '9', '', '-', '\told'],
				['pi-chat-diff-added', '', '9', '+', '\tnew'],
				['pi-chat-diff-added', '', '10', '+', '\t<img>'],
				['pi-chat-diff-hunk', '@@ -40 +41,0 @@'],
				['pi-chat-diff-removed', '40', '', '-', 'gone'],
				['pi-chat-diff-note', '\\ No newline at end of file'],
			],
			imageElements: 0,
		});
	});
});
