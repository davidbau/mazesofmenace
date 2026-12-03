// Native level positioning and overview share the live window function state.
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
        for (const def of definitions.values()) {
            if (name === 'Sokoban' && def.nativeRole === 'sokoban') return environment.services.literal(def.displayName);
            const level = def.levels.find(item => item.id === name);
            if (level?.displayName) return environment.services.literal(level.displayName);
        }
        return pointer;
    };
    return connectNativeDisplayWindows(environment, services, schema, dungeonWindowFields, 'dungeon');
}
