/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { joinPath } from '../../../../../base/common/resources.js';
import { URI } from '../../../../../base/common/uri.js';
import { upcastPartial } from '../../../../../base/test/common/mock.js';
import { ICommandService } from '../../../../../platform/commands/common/commands.js';
import { TestConfigurationService } from '../../../../../platform/configuration/test/common/testConfigurationService.js';
import { IPathService } from '../../../../../platform/path/common/pathService.js';
import { openMeditationGalleryCommand } from '../../../mediaPreview/common/meditationGallery.js';
import { NullFilesConfigurationService, TestFileService } from '../../../../test/common/workbenchTestServices.js';
import { ExplorerProjectActions } from '../../browser/views/ExplorerProjectActions.js';
import { ExplorerItem } from '../../common/explorerModel.js';

suite('Files - Explorer Project Actions', () => {
	const store = ensureNoDisposablesAreLeakedInTestSuite();
	const home = URI.file('/home');
	function userHome(options: { preferLocal: true }): URI;
	function userHome(options?: { preferLocal: boolean }): Promise<URI>;
	function userHome(options?: { preferLocal: boolean }): URI | Promise<URI> {
		return options?.preferLocal ? home : Promise.resolve(home);
	}
	const paths = upcastPartial<IPathService>({ userHome });

	test('starts a project-scoped chat before collapse without toggling the tree row', () => {
		const host = document.createElement('div');
		const project = new ExplorerItem(URI.file('/project'), new TestFileService(), new TestConfigurationService(), NullFilesConfigurationService, undefined, true);
		const calls: ExplorerItem[] = [];
		host.onclick = () => assert.fail('Toolbar clicks must not reach the tree row');
		const commands: { id: string; resource: URI }[] = [];
		const commandService = upcastPartial<ICommandService>({ executeCommand: async (id: string, resource: URI) => { commands.push({ id, resource }); return undefined; } });
		const actions = store.add(new ExplorerProjectActions(host, project, target => { calls.push(target); }, commandService, paths));
		assert.strictEqual(host.querySelectorAll('.action-label').length, 2);
		for (const button of host.querySelectorAll<HTMLElement>('.action-label')) {
			button.click();
		}
		assert.deepStrictEqual({ calls, commands }, { calls: [project], commands: [{ id: 'piChat.newChat', resource: project.resource }] });
		actions.dispose();
		assert.strictEqual(host.childElementCount, 0);
	});

	test('opens the meditation gallery from its project row before the chat and collapse actions', () => {
		const host = document.createElement('div');
		const repo = joinPath(home, 'Documents', 'VSCode', 'ai-gen-med-songs');
		const project = new ExplorerItem(repo, new TestFileService(), new TestConfigurationService(), NullFilesConfigurationService, undefined, true);
		const actions: (string | URI)[][] = [];
		const commands = upcastPartial<ICommandService>({ executeCommand: async (id: string, resource: URI) => { actions.push([id, resource]); return undefined; } });
		store.add(new ExplorerProjectActions(host, project, () => {}, commands, paths));
		const buttons = host.querySelectorAll<HTMLElement>('.action-label');
		buttons[0]?.click();
		assert.deepStrictEqual({ buttons: buttons.length, actions }, { buttons: 3, actions: [[openMeditationGalleryCommand, repo]] });
	});
});
