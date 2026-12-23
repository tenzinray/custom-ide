/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { CancellationToken } from '../../../../../base/common/cancellation.js';
import { URI } from '../../../../../base/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { FileType, IFileSystemProvider } from '../../../../../platform/files/common/files.js';
import { FolderMediaListing, FolderMediaScan } from '../../common/folderMediaScan.js';

suite('Folder Media Scan', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

	test('paginates nested media, includes ignored folders, and skips dependencies and links', async () => {
		const visited: string[] = [];
		const folders = new Map<string, [string, FileType][]>([
			['/repo', [['.git', FileType.Directory], ['.gitignore', FileType.File], ['generated', FileType.Directory], ['node_modules', FileType.Directory], ['link', FileType.Directory | FileType.SymbolicLink], ['root.png', FileType.File]]],
			['/repo/generated', [['track.WAV', FileType.File], ['img.PNG', FileType.File]]],
		]);
		const provider: Pick<IFileSystemProvider, 'readdir'> = {
			async readdir(folder) {
				visited.push(folder.path);
				return folders.get(folder.path)!;
			},
		};
		const root = URI.file('/repo');
		const images = new FolderMediaScan(root, 'image', provider, CancellationToken.None);
		const first = await images.nextPage(1);
		const second = await images.nextPage();
		const audio = await new FolderMediaScan(root, 'audio', provider, CancellationToken.None).nextPage();
		assert.deepStrictEqual({
			first: first.files.map(file => file.path), more: !first.done,
			second: second.files.map(file => file.path), done: second.done,
			audio: audio.files.map(file => file.path), visited,
		}, {
			first: ['/repo/generated/img.PNG'], more: true,
			second: ['/repo/root.png'], done: true,
			audio: ['/repo/generated/track.WAV'], visited: ['/repo', '/repo/generated', '/repo', '/repo/generated'],
		});
	});

	test('reports the total and the actual size of the final batch', async () => {
		const root = URI.file('/repo');
		const scan = new FolderMediaScan(root, 'image', {
			async readdir() {
				return Array.from({ length: 64 }, (_, index) => [`img${index}.png`, FileType.File]);
			},
		}, CancellationToken.None);
		const listing = new FolderMediaListing(scan, 'image');
		await listing.loadMore();
		const first = [listing.shown, listing.total, listing.nextCount];
		await listing.loadMore();
		assert.deepStrictEqual({ first, final: [listing.shown, listing.total, listing.nextCount, listing.done] }, { first: [60, 64, 4], final: [64, 64, 0, true] });
	});

	test('counts beyond a sparse first slice and fills the initial page', async () => {
		const root = URI.file('/repo');
		const folders: [string, FileType][] = Array.from({ length: 70 }, (_, i) => [`d${String(i).padStart(2, '0')}`, FileType.Directory]);
		const listing = new FolderMediaListing(new FolderMediaScan(root, 'image', {
			async readdir(folder) {
				if (folder.path === root.path) { return folders; }
				if (folder.path.endsWith('/d00')) { return [['first.png', FileType.File]]; }
				if (folder.path.endsWith('/d69')) { return Array.from({ length: 40 }, (_, index) => [`img${index}.png`, FileType.File]); }
				return [];
			},
		}, CancellationToken.None), 'image');
		await listing.loadMore();
		const initial = [listing.shown, listing.total];
		await listing.countRemaining(CancellationToken.None, () => listing.revealInitialPage());
		assert.deepStrictEqual([initial, [listing.shown, listing.total]], [[1, undefined], [41, 41]]);
	});

	test('yields after a bounded number of directories and resumes on the next page', async () => {
		const root = URI.file('/repo');
		const dirs: [string, FileType][] = Array.from({ length: 70 }, (_, index) => [`d${index.toString().padStart(2, '0')}`, FileType.Directory]);
		const scan = new FolderMediaScan(root, 'audio', {
			async readdir(folder) {
				return folder.path === root.path ? dirs : folder.path.endsWith('/d69') ? [['song.mp3', FileType.File]] : [];
			},
		}, CancellationToken.None);
		const first = await scan.nextPage();
		const second = await scan.nextPage();
		assert.deepStrictEqual([first.files.length, first.done, second.files.map(file => file.path), second.done], [0, false, ['/repo/d69/song.mp3'], true]);
	});
});
