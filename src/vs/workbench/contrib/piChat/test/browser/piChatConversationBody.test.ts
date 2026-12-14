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
import { PiChatConversationBody } from '../../browser/body/PiChatConversationBody.js';
import { PiChatMessageCopy } from '../../browser/body/PiChatMessageCopy.js';
import { InMemoryTestFileService } from '../../../../test/common/workbenchTestServices.js';
import { PiChatSessionLoadService } from '../../browser/PiChatSessionLoadService.js';
import { PiChatMessage } from '../../common/pi-chat-types.js';

suite('PiChatConversationBody', () => {
	const store = ensureNoDisposablesAreLeakedInTestSuite();
	let body: PiChatConversationBody;
	let rendered: string[];

	setup(() => {
		const host = append(mainWindow.document.body, $('div'));
		store.add(toDisposable(() => host.remove()));
		rendered = [];
		const markdown = new class extends mock<IMarkdownRendererService>() {
			override render({ value }: Parameters<IMarkdownRendererService['render']>[0]) {
				rendered.push(value);
				const element = $('div', {}, value);
				if (value === 'with image') { append(element, $('img')); }
				return { element, dispose() {} };
			}
		}();
		body = store.add(new PiChatConversationBody(host, () => {}, () => {}, markdown, new PiChatMessageCopy(async () => {}), () => {}, () => {}, '/repo', async () => {}, $('div')));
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

	test('shows attachment basenames and separate full command, edit patch and output', () => {
		const command = `printf '${'x'.repeat(1500)}'`;
		body.update([
			{ id: 'user', role: 'user', content: 'see [image.png](file:///repo/assets/image.png)' },
			{ id: 'command', role: 'assistant', kind: 'tool', toolName: 'bash', input: command, output: 'command output', state: 'completed' },
			{ id: 'edit', role: 'assistant', kind: 'tool', toolName: 'edit', input: 'src/file.ts', output: 'Successfully replaced 1 block.', diff: '-old\n+new', state: 'completed' },
		], 3, []);
		assert.deepStrictEqual({ attachment: body.element.querySelector('a[data-pi-attachment]')?.textContent, sections: [...body.element.querySelectorAll('details pre')].map(pre => pre.textContent) }, {
			attachment: 'image.png', sections: [command, 'command output', '-old\n+new', 'Successfully replaced 1 block.'],
		});
	});
});
