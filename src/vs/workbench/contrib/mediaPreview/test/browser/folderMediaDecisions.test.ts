/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { dirname } from '../../../../../base/common/resources.js';
import { URI } from '../../../../../base/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { FileService } from '../../../../../platform/files/common/fileService.js';
import { InMemoryFileSystemProvider } from '../../../../../platform/files/common/inMemoryFilesystemProvider.js';
import { NullLogService } from '../../../../../platform/log/common/log.js';
import { FolderMediaDecisionsService } from '../../browser/folderMediaDecisionsService.js';
import { validateCuratedMedia } from '../../common/curatedMedia.js';

suite('Folder Media Decisions', () => {
	const store = ensureNoDisposablesAreLeakedInTestSuite();
	const repo = URI.file('/repo');
	const paths = [URI.file('/tracks/a.wav').fsPath, URI.file('/tracks/b.wav').fsPath];
	const media = { kind: 'audio', files: paths, actions: [{ label: 'Keep', value: 'keep', color: '#227744' }, { label: 'Delete', value: 'delete', color: '#aa3344' }] };

	test('validates optional choices and rejects ambiguous values or invalid colors', () => {
		assert.deepStrictEqual([
			validateCuratedMedia(media)?.actions,
			validateCuratedMedia({ ...media, actions: [media.actions[0], media.actions[0]] }),
			validateCuratedMedia({ ...media, actions: [{ ...media.actions[0], color: 'red' }] }),
		], [media.actions, undefined, undefined]);
	});

	test('creates the results on first choice and restores the latest choice for each item', async () => {
		const files = store.add(new FileService(new NullLogService()));
		store.add(files.registerProvider(repo.scheme, store.add(new InMemoryFileSystemProvider())));
		const review = validateCuratedMedia(media)!;
		const first = new FolderMediaDecisionsService(files, repo, review);
		assert.deepStrictEqual([await first.load(), await files.exists(dirname(first.resource))], [undefined, false]);
		await assert.rejects(first.save(0, 'other'));
		await first.save(0, 'keep');
		const reopened = new FolderMediaDecisionsService(files, repo, review);
		await Promise.all([first.save(0, 'delete'), reopened.save(1, 'keep')]);
		assert.deepStrictEqual({ folder: dirname(reopened.resource).path, entries: await reopened.load() }, {
			folder: '/repo/media-decisions', entries: [{ index: 0, path: paths[0], response: 'delete' }, { index: 1, path: paths[1], response: 'keep' }],
		});
	});
});
