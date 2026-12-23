/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { dirname } from '../../../../base/common/resources.js';
import { URI, UriComponents } from '../../../../base/common/uri.js';
import { localize2 } from '../../../../nls.js';
import { Action2, MenuId, registerAction2 } from '../../../../platform/actions/common/actions.js';
import { CommandsRegistry, ICommandService } from '../../../../platform/commands/common/commands.js';
import { IsWebContext } from '../../../../platform/contextkey/common/contextkeys.js';
import { ContextKeyExpr } from '../../../../platform/contextkey/common/contextkey.js';
import { IInstantiationService, ServicesAccessor } from '../../../../platform/instantiation/common/instantiation.js';
import { Registry } from '../../../../platform/registry/common/platform.js';
import { IWorkspaceContextService } from '../../../../platform/workspace/common/workspace.js';
import { ResourceContextKey, WorkspaceFolderCountContext } from '../../../common/contextkeys.js';
import { EditorExtensions, IEditorFactoryRegistry, IEditorSerializer } from '../../../common/editor.js';
import { IEditorService } from '../../../services/editor/common/editorService.js';
import { REVEAL_IN_EXPLORER_COMMAND_ID, REVEAL_IN_EXPLORER_LABEL, REVEAL_IN_OS_COMMAND_ID, REVEAL_IN_OS_LABEL } from '../../files/browser/fileConstants.js';
import { ExplorerFolderContext, VIEW_ID } from '../../files/common/files.js';
import { curatedMediaFilePath, openCuratedMediaCommand, validateCuratedMedia } from '../common/curatedMedia.js';
import { FolderMediaKind } from '../common/folderMediaScan.js';
import { FolderMediaEditorInput } from './folderMediaEditorInput.js';

class FolderMediaEditorInputSerializer implements IEditorSerializer {
	canSerialize(): boolean { return true; }

	serialize(input: FolderMediaEditorInput): string {
		return JSON.stringify({ folder: input.folder.toJSON(), kind: input.kind, curated: input.curated, reviewRepo: input.reviewRepo?.toJSON() });
	}

	deserialize(instantiationService: IInstantiationService, serializedEditor: string): FolderMediaEditorInput | undefined {
		const data: { folder?: UriComponents; kind?: FolderMediaKind; curated?: unknown; reviewRepo?: UriComponents } = JSON.parse(serializedEditor);
		if (data.curated !== undefined) {
			const curated = validateCuratedMedia(data.curated);
			return curated ? instantiationService.createInstance(FolderMediaEditorInput, dirname(URI.file(curatedMediaFilePath(curated.files[0]))), curated.kind, curated, data.reviewRepo?.scheme === 'file' ? URI.revive(data.reviewRepo) : undefined) : undefined;
		}
		if (!data.folder?.scheme || (data.kind !== 'image' && data.kind !== 'audio')) { return undefined; }
		return instantiationService.createInstance(FolderMediaEditorInput, URI.revive(data.folder), data.kind, undefined, undefined);
	}
}

Registry.as<IEditorFactoryRegistry>(EditorExtensions.EditorFactory).registerEditorSerializer(FolderMediaEditorInput.typeId, FolderMediaEditorInputSerializer);

CommandsRegistry.registerCommand(openCuratedMediaCommand, async (accessor, data: unknown, repo?: URI) => {
	const curated = validateCuratedMedia(data);
	if (!curated) { return; }
	const instantiation = accessor.get(IInstantiationService);
	const editors = accessor.get(IEditorService);
	const input = instantiation.createInstance(FolderMediaEditorInput, dirname(URI.file(curatedMediaFilePath(curated.files[0]))), curated.kind, curated, URI.isUri(repo) && repo.scheme === 'file' ? repo : undefined);
	await editors.openEditor(input, { pinned: true });
});

function registerFolderMediaAction(kind: FolderMediaKind, title: ReturnType<typeof localize2>, order: number): void {
	registerAction2(class extends Action2 {
		constructor() {
			super({
				id: `workbench.files.action.seeAllFolderMedia.${kind}`,
				title,
				menu: [
					{ id: MenuId.ExplorerContextTop, group: 'media', order, when: ContextKeyExpr.and(ExplorerFolderContext, ResourceContextKey.IsFileSystemResource) },
					// The root is a view header rather than a tree row in a single-folder window.
					{ id: MenuId.ViewTitleContext, group: '0_media', order, when: ContextKeyExpr.and(ContextKeyExpr.equals('view', VIEW_ID), WorkspaceFolderCountContext.isEqualTo(1)) },
				],
			});
		}

		override async run(accessor: ServicesAccessor, folder?: URI): Promise<void> {
			const instantiation = accessor.get(IInstantiationService);
			const editors = accessor.get(IEditorService);
			const workspace = accessor.get(IWorkspaceContextService).getWorkspace();
			const target = URI.isUri(folder) ? folder : workspace.folders.length === 1 ? workspace.folders[0].uri : undefined;
			if (!target) { return; }
			const input = editors.editors.find(editor => editor instanceof FolderMediaEditorInput && editor.isFor(target, kind))
				?? instantiation.createInstance(FolderMediaEditorInput, target, kind, undefined, undefined);
			await editors.openEditor(input, { pinned: true, revealIfOpened: true });
		}
	});
}

registerFolderMediaAction('image', localize2('folderMedia.seeAllImages', "See All Images"), 20);
registerFolderMediaAction('audio', localize2('folderMedia.seeAllAudios', "See All Audios"), 21);

function registerFolderMediaReveal(command: string, title: ReturnType<typeof localize2>, order: number, nativeOnly: boolean): void {
	registerAction2(class extends Action2 {
		constructor() {
			super({
				id: `workbench.folderMedia.${command}`,
				title,
				menu: {
					id: MenuId.WebviewContext, group: 'navigation', order,
					when: ContextKeyExpr.and(
						ContextKeyExpr.regex('webviewId', /^workbench\.input\.folderMedia\.(image|audio)$/),
						ContextKeyExpr.greaterEquals('folderMediaFileIndex', 0),
						nativeOnly ? ContextKeyExpr.and(IsWebContext.negate(), ContextKeyExpr.has('folderMediaLocalFile')) : undefined,
					),
				},
			});
		}

		override async run(accessor: ServicesAccessor, context?: { folderMediaFileIndex?: number }): Promise<void> {
			const editor = accessor.get(IEditorService).activeEditor;
			const commands = accessor.get(ICommandService);
			const file = editor instanceof FolderMediaEditorInput ? editor.getDisplayedFile(context?.folderMediaFileIndex) : undefined;
			if (file) { await commands.executeCommand(command, file); }
		}
	});
}

registerFolderMediaReveal(REVEAL_IN_OS_COMMAND_ID, REVEAL_IN_OS_LABEL, 1, true);
registerFolderMediaReveal(REVEAL_IN_EXPLORER_COMMAND_ID, REVEAL_IN_EXPLORER_LABEL, 2, false);
