import { decodeNativeText, encodeNativeText } from './livesnap-state.js';

import { colornames, attrnames } from '../ported/coloratt.js';
import layouts from '../wasm/tu-layouts.json' with {type:'json'};

// The first nameless entry separates the canonical names from the option parser's aliases.
function canonicalNames(rows,field) {
    const names=[];
    for(const row of rows){
        if(!row.name)break;
        names[layouts.coloratt[row[field]]]=row.name;
    }
    return names;
}
export const colors=canonicalNames(colornames,'color');
export const attrs=canonicalNames(attrnames,'attr');

export function transferMenuOptions(env, display, importing) {
    const globals=env.globals, flags=globals.iflags;
    const menu=globals.gm;
    const call=env.invoke;
    if(!importing){
        const rules=[];
        for(let rule=menu.menu_colorings;rule;rule=rule.next){
            const attr=rule.attr?'&'+attrs[rule.attr]:'';
            rules.push({bytes:env.memory.readString(rule.origstr),colorSpec:colors[rule.color]+attr});
        }
        if(rules.length)display.menuColorRules=rules.reverse().map(({bytes,colorSpec})=>
            ({pattern:decodeNativeText(bytes),colorSpec}));
        return;
    }
    flags.menu_head_objsym=Number(!!(flags.menuobjsyms&1));
    flags.use_menu_glyphs=Number(!!(flags.menuobjsyms&6));
    // free_menu_coloring also destroys the separate color-selection menu's rules.
    while(menu.menu_colorings)call('free_one_menu_coloring',0);
    for(const {pattern,colorSpec} of display.menuColorRules??[]){
        const [colorName,attribute='none']=colorSpec.split('&');
        call('add_menu_coloring_parsed',env.services.literal(encodeNativeText(pattern)),colors.indexOf(colorName),attrs.indexOf(attribute));
    }
    // The native parser enables coloring when it adds a rule.
    flags.use_menu_color=Number(!!display.useMenuColor);
}
