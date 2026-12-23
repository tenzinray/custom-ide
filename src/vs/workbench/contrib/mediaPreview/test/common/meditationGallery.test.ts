/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { joinPath } from '../../../../../base/common/resources.js';
import { URI } from '../../../../../base/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { FileType } from '../../../../../platform/files/common/files.js';
import { isMeditationGalleryRepo, readMeditationGallery } from '../../common/meditationGallery.js';

suite('Meditation Gallery', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

	test('limits the shortcut to the meditation repo and chooses covers and scripts', async () => {
		const home = URI.file('/home');
		const repo = joinPath(home, 'Documents', 'VSCode', 'ai-gen-med-songs');
		const byPath = new Map<string, [string, FileType][]>([
			['fulls', [['Full', FileType.Directory]]],
			['fulls/Full', [['images', FileType.Directory], ['script.md', FileType.File]]],
			['fulls/Full/images', [['a.png', FileType.File], ['image.png', FileType.File]]],
			['fulls-writting', [['Draft', FileType.Directory]]],
			['fulls-writting/Draft', [['images', FileType.Directory], ['script.md', FileType.File]]],
			['fulls-writting/Draft/images', [['notes.txt', FileType.File], ['z.png', FileType.File], ['a.JPG', FileType.File]]],
			['fulls-breathwork', [['Breath', FileType.Directory]]],
		]);
		const entries = await readMeditationGallery(repo, {
			async readdir(resource) { return byPath.get(resource.path.slice(repo.path.length + 1)) ?? []; },
		});
		assert.deepStrictEqual({
			visible: isMeditationGalleryRepo(repo, home), clone: isMeditationGalleryRepo(joinPath(home, 'ai-gen-med-songs'), home),
			entries: entries.map(({ category, name, cover, script }) => [category, name, cover?.path.split('/').pop(), !!script]),
		}, { visible: true, clone: false, entries: [['fulls', 'Full', 'image.png', true], ['fulls-writting', 'Draft', 'a.JPG', true], ['fulls-breathwork', 'Breath', undefined, false]] });
	});
});
