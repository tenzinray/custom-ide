/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { DeferredPromise } from '../../../../../base/common/async.js';
import { URI } from '../../../../../base/common/uri.js';
import { mock } from '../../../../../base/test/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { ICommandService } from '../../../../../platform/commands/common/commands.js';
import { PiChatReasoningService } from '../../browser/PiChatReasoningService.js';
import { PiChatReasoning } from '../../common/pi-chat-run-types.js';
import { PiChatSessionSummary } from '../../common/pi-chat-types.js';

suite('Pi Chat Reasoning', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

	test('uses the pending choice when supported and ignores a stale model response', async () => {
		const stale = new DeferredPromise<PiChatReasoning>();
		const supported: PiChatReasoning = { level: 'medium', levels: ['medium', 'high'] };
		const commands = new class extends mock<ICommandService>() {
			override async executeCommand<T>(_command: string, _id: string, _file: string, _cwd: string, model: string): Promise<T> {
				return (model === 'old' ? stale.p : supported) as T;
			}
		}();
		const summary = { id: 'chat', repoPath: '/project', sessionFile: URI.file('/session.jsonl') } as PiChatSessionSummary;
		const service = new PiChatReasoningService(commands);
		const updates: (PiChatReasoning | undefined)[] = [];
		const oldLoad = service.load(summary, 'old', result => updates.push(result));
		service.select(summary.id, 'high');
		await service.load(summary, 'new', result => updates.push(result));
		await stale.complete({ level: 'off', levels: ['off'] });
		await oldLoad;
		assert.deepStrictEqual(updates, [{ ...supported, level: 'high' }]);
	});
});
