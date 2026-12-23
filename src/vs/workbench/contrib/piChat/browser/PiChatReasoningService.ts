/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ICommandService } from '../../../../platform/commands/common/commands.js';
import { PiChatReasoning } from '../common/pi-chat-run-types.js';
import { PiChatSessionSummary } from '../common/pi-chat-types.js';

/** Keeps composer choices separate from Pi's persisted settings until a turn starts. */
export class PiChatReasoningService {
	private readonly pending = new Map<string, string>();
	private request = 0;

	constructor(private readonly commands: ICommandService) { }

	select(id: string, level: string): void { this.pending.set(id, level); }
	get(id: string): string | undefined { return this.pending.get(id); }
	clear(id: string): void { this.pending.delete(id); }

	async load(summary: PiChatSessionSummary, model: string | undefined, update: (reasoning: PiChatReasoning | undefined) => void): Promise<void> {
		const request = ++this.request;
		let reasoning: PiChatReasoning | undefined;
		try {
			reasoning = await this.commands.executeCommand<PiChatReasoning | undefined>('piChat.reasoning', summary.id, summary.sessionFile.fsPath, summary.repoPath, model);
		} catch { /* An unavailable model should not prevent sending a prompt. */ }
		if (request !== this.request) { return; }
		const pending = this.get(summary.id);
		if (pending && reasoning?.levels.includes(pending)) {
			reasoning = { ...reasoning, level: pending };
		} else if (reasoning) {
			this.clear(summary.id);
		}
		update(reasoning);
	}
}
