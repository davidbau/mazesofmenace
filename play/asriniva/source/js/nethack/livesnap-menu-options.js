import { decodeNativeText, encodeNativeText, gameGlobals } from './livesnap-state.js';

const objectSymbols=['none','headers','entries','headers and entries','entries without headers','headers or entries'];

export function transferMenuOptions(env, display, writing) {
    const G=gameGlobals(env), flags=G('iflags','struct instance_flags');
    const heading=flags.menu_headings, menu=G('gm');
    const call=(name,...args)=>env.resolve(name)(...args);
    const nameOf=(kind,value)=>{
        const text=call(kind==='color'?'clr2colorname':'attr2attrname',value);
        return text?env.memory.readString(text):null;
    };
    const numberOf=(kind,name)=>{
        const value=call(kind==='color'?'match_str2clr':'match_str2attr',env.services.literal(name),1);
        if(value<0 || nameOf(kind,value)!==name)
            throw Error('Invalid menu '+kind+' '+name);
        return value;
    };
    if(!writing){
        if(flags.menuobjsyms!==4)display.menuObjectSymbols=objectSymbols[flags.menuobjsyms];
        const color=nameOf('color',heading.color), attribute=nameOf('attribute',heading.attr);
        if(color!=='no color')display.menuHeadingColor=color;
        if(attribute!=='inverse')display.menuHeadingAttribute=attribute;
        const rules=[];
        for(let rule=menu.menu_colorings;rule;rule=rule.next){
            const attr=rule.attr?'&'+nameOf('attribute',rule.attr):'';
            rules.push({pattern:decodeNativeText(env.memory.readString(rule.origstr)),colorSpec:nameOf('color',rule.color)+attr});
        }
        if(rules.length)display.menuColorRules=rules.reverse();
        return;
    }
    const symbols=objectSymbols.indexOf(display.menuObjectSymbols??'entries without headers');
    if(symbols<0)throw Error('Invalid menu object symbols '+display.menuObjectSymbols);
    flags.menuobjsyms=symbols;
    flags.menu_head_objsym=Number(!!(symbols&1));
    flags.use_menu_glyphs=Number(!!(symbols&6));
    const color=numberOf('color',display.menuHeadingColor??'no color');
    const attr=numberOf('attribute',display.menuHeadingAttribute??'inverse');
    if(heading.color!==color || heading.attr!==attr){
        heading.color=color;
        heading.attr=attr;
        const inventory=env.memory.view.getInt32(env.requireGlobal('WIN_INVEN'),true);
        call('adjust_menu_promptstyle',inventory,heading.address);
    }
    // free_menu_coloring also destroys the separate color-selection menu's rules.
    while(menu.menu_colorings)call('free_one_menu_coloring',0);
    for(const {pattern,colorSpec} of display.menuColorRules??[]){
        const [colorName,attribute='none',extra]=colorSpec.split('&');
        if(extra!==undefined || pattern.includes('\0') || !call('add_menu_coloring_parsed',env.services.literal(encodeNativeText(pattern)),
            numberOf('color',colorName),numberOf('attribute',attribute)))throw Error('Invalid menu color rule '+pattern);
    }
    // The native parser enables coloring when it adds a rule.
    flags.use_menu_color=Number(!!display.useMenuColor);
}
