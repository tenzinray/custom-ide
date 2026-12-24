/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { getActiveWindow } from '../../../../base/browser/dom.js';
import { Schemas } from '../../../../base/common/network.js';
import { URI } from '../../../../base/common/uri.js';
import { CommandsRegistry } from '../../../../platform/commands/common/commands.js';
import { INativeHostService } from '../../../../platform/native/common/native.js';
import { FOLDER_MEDIA_AUDIO_TEMPO_COMMAND_ID, FOLDER_MEDIA_NATIVE_DRAG_COMMAND_ID } from '../common/mediaPreview.js';

CommandsRegistry.registerCommand(FOLDER_MEDIA_AUDIO_TEMPO_COMMAND_ID, async (accessor, resource: URI, speed: number) => {
	if (URI.isUri(resource) && resource.scheme === Schemas.file) {
		return accessor.get(INativeHostService).previewAudioTempo(resource.fsPath, speed);
	}
	return undefined;
});

CommandsRegistry.registerCommand(FOLDER_MEDIA_NATIVE_DRAG_COMMAND_ID, async (accessor, resource: URI) => {
	if (URI.isUri(resource) && resource.scheme === Schemas.file) {
		await accessor.get(INativeHostService).startFileDrag(resource.fsPath, { targetWindowId: getActiveWindow().vscodeWindowId });
	}
});
