/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { VSBuffer } from '../../../../../base/common/buffer.js';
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

	test('saves and restores audio positions and completed ranges in separate reviews', async () => {
		const files = store.add(new FileService(new NullLogService()));
		store.add(files.registerProvider(repo.scheme, store.add(new InMemoryFileSystemProvider())));
		const point = validateCuratedMedia({ kind: 'audio', files: paths, selection: 'position' })!;
		const range = validateCuratedMedia({ kind: 'audio', files: paths, selection: 'range' })!;
		const points = new FolderMediaDecisionsService(files, repo, point);
		const ranges = new FolderMediaDecisionsService(files, repo, range);
		await assert.rejects(ranges.save(0, { start: 4.125 }));
		await assert.rejects(ranges.save(0, { start: 4.125, end: 2 }));
		assert.strictEqual(await files.exists(ranges.resource), false);
		await points.save(0, { position: 0 });
		await points.save(0, { position: 1.234 });
		await ranges.save(0, { start: 2.125, end: 4.5 });
		assert.deepStrictEqual([
			await new FolderMediaDecisionsService(files, repo, point).load(),
			await new FolderMediaDecisionsService(files, repo, range).load(),
			validateCuratedMedia({ ...media, selection: 'range' }),
		], [[{ index: 0, path: paths[0], position: 1.234 }], [{ index: 0, path: paths[0], start: 2.125, end: 4.5 }], undefined]);
	});

	test('saves gain decisions for both background tracks and cues in display order', async () => {
		const files = store.add(new FileService(new NullLogService()));
		store.add(files.registerProvider(repo.scheme, store.add(new InMemoryFileSystemProvider())));
		const payload = { kind: 'audio', background: [paths[0]], files: [paths[1]], selection: 'gain' };
		const review = validateCuratedMedia(payload)!;
		const gains = new FolderMediaDecisionsService(files, repo, review);
		await assert.rejects(gains.save(0, { gainMultiplier: 1.51 }));
		await assert.rejects(gains.save(0, { gainMultiplier: '1.5' }));
		assert.strictEqual(await files.exists(gains.resource), false);
		await gains.save(0, { gainMultiplier: 1.5 });
		await gains.save(1, { gainMultiplier: 0 });
		assert.deepStrictEqual([
			await new FolderMediaDecisionsService(files, repo, review).load(),
			validateCuratedMedia({ ...payload, background: undefined }),
			validateCuratedMedia({ ...payload, selection: undefined })?.selection,
		], [[{ index: 0, path: paths[0], gainMultiplier: 1.5, gainDb: 3.52, role: 'background' }, { index: 1, path: paths[1], gainMultiplier: 0, gainDb: null, role: 'cue' }], undefined, undefined]);
	});

	test('reads legacy percentage gains without changing their playback level', async () => {
		const files = store.add(new FileService(new NullLogService()));
		store.add(files.registerProvider(repo.scheme, store.add(new InMemoryFileSystemProvider())));
		const review = validateCuratedMedia({ kind: 'audio', files: paths, background: [], selection: 'gain' })!;
		const gains = new FolderMediaDecisionsService(files, repo, review);
		await files.createFolder(dirname(gains.resource));
		await files.createFile(gains.resource, VSBuffer.fromString(JSON.stringify({ decisions: [{ index: 0, path: paths[0], gain: 66 }] })));
		assert.deepStrictEqual(await gains.load(), [{ index: 0, path: paths[0], gainMultiplier: 0.66, gainDb: -3.61, role: 'cue' }]);
	});

	test('creates the results on first choice and restores the latest choice for each item', async () => {
		const files = store.add(new FileService(new NullLogService()));
		store.add(files.registerProvider(repo.scheme, store.add(new InMemoryFileSystemProvider())));
		const review = validateCuratedMedia(media)!;
		const first = new FolderMediaDecisionsService(files, repo, review);
		assert.deepStrictEqual([await first.load(), await files.exists(dirname(first.resource))], [undefined, false]);
		await assert.rejects(first.save(0, { response: 'other' }));
		await first.save(0, { response: 'keep' });
		const reopened = new FolderMediaDecisionsService(files, repo, review);
		await Promise.all([first.save(0, { response: 'delete' }), reopened.save(1, { response: 'keep' })]);
		assert.deepStrictEqual({ folder: dirname(reopened.resource).path, entries: await reopened.load() }, {
			folder: '/repo/media-decisions', entries: [{ index: 0, path: paths[0], response: 'delete' }, { index: 1, path: paths[1], response: 'keep' }],
		});
	});
});
