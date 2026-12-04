// Native level positioning and overview share the live window function state.
import { replacementBranchName } from '../extension-dungeon.js';
import { connectNativeDisplayWindows } from './display-window-callbacks.js';
export const dungeonWindowFields = Object.freeze(["win_clear_nhwindow", "win_cliparound", "win_putstr",
    "win_create_nhwindow", "win_start_menu", "win_putstr", "win_putstr", "win_end_menu",
    "win_destroy_nhwindow", "win_putstr", "win_putstr", "win_putstr", "win_putstr", "win_putstr",
    "win_putstr", "win_putstr", "win_display_nhwindow", "win_destroy_nhwindow", "win_putstr",
    "win_putstr", "win_putstr", "win_create_nhwindow", "win_start_menu", "win_end_menu",
    "win_destroy_nhwindow"
]);
export function connectNativeDungeonWindows(environment, services, schema) {
    services.extensionLabel = pointer => {
        const definitions = environment.extensions?.installed?.definitions;
        if (!definitions?.size) return pointer;
        const name = environment.memory.readString(pointer);
        const branch = name === 'Sokoban' && replacementBranchName(environment);
        if (branch) return environment.services.literal(branch);
        for (const def of definitions.values()) {
            const level = def.levels.find(item => item.id === name);
            if (level?.displayName) return environment.services.literal(level.displayName);
        }
        return pointer;
    };
    // The Sokoban replacement declares its floors in entry-to-summit order.
    services.extensionFloor = depth => {
        const installed = environment.extensions?.installed;
        if (!installed) return;
        for (const [id, def] of installed.definitions) {
            if (def.nativeRole !== 'sokoban') continue;
            const floor = def.levels[def.levels.length - depth];
            if (floor) return { label: floor.displayName && environment.services.literal(floor.displayName),
                solved: installed.apis.get(id).state.get(floor.completionState) === true };
        }
    };
    return connectNativeDisplayWindows(environment, services, schema, dungeonWindowFields, 'dungeon');
}
