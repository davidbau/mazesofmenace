import { loadSymbolSet, transferCustomGlyphs } from './livesnap-custom-glyphs.js';
import { loadsyms } from '../ported/symbols.js';
import { layouts, invalidState } from './livesnap-state.js';

const layout=layouts.symbols, boulder=layout.SYM_OFF_X+layout.SYM_BOULDER, defaultBoulder=96;
const overrideFields=['primarySymbolOverrides','rogueSymbolOverrides'];
// Use the same field and optional class offset as the native loadsyms initializer.
const symbolNames=[];
export const terrainSymbols=new Map();
for(const {range,idx,name} of loadsyms){
    if(!name || range==='SYM_CONTROL')continue;
    const [field,offset]=idx.split(' + '), index=layout[field]+(offset?layout[offset]:0);
    symbolNames[index]=name;
    if(range==='SYM_PCHAR')terrainSymbols.set(name,index);
}

const symbolSets=['primarySymbolSet','rogueSymbolSet'];
function desiredOverrides(display,slot,launched){
    const saved=display[overrideFields[slot]];
    // Nothing during play removes a SYMBOLS option, so a save without the array keeps the launch overrides.
    const desired=Uint8Array.from({length:layout.SYM_MAX},(_,sym)=>saved?0:launched[sym]);
    const {boulderCodePoint=defaultBoulder}=display;
    desired[boulder]=boulderCodePoint===defaultBoulder?0:boulderCodePoint;
    for(const {symbol,codePoint} of saved??[]){
        const sym=symbolNames.indexOf(symbol);
        if(sym<0)invalidState('symbol '+symbol);
        desired[sym]=codePoint;
    }
    return desired;
}
export function transferSymbolOptions(env,display,importing){
    const {globals}=env, slots=[globals.go.ov_primary_syms,globals.go.ov_rogue_syms];
    const overrides=importing && slots.map((launched,slot)=>desiredOverrides(display,slot,launched));
    let changed=false;
    for(const [slot,key] of symbolSets.entries()){
        const namePointer=globals.gs.symset[slot].name,current=namePointer?env.memory.readString(namePointer):null;
        if(!importing){
            if(namePointer)display[key]=current;
            continue;
        }
        // init_*_symbols uses get_othersym() for these six slots. Clear the prior
        // set's fallback bytes and overrides before it builds the new named base.
        // The base is already right when the set and these slots' overrides match.
        const name=display[key],over=slots[slot],desired=overrides[slot];
        let reload=current!==(name??null);
        for(let sym=layout.SYM_OFF_X;sym<layout.SYM_MAX;sym++)if(over[sym]!==desired[sym])reload=true;
        if(!reload)continue;
        const base=slot?globals.gr.rogue_syms:globals.gp.primary_syms;
        for(let sym=layout.SYM_OFF_X;sym<layout.SYM_MAX;sym++)base[sym]=over[sym]=0;
        if(name)loadSymbolSet(env,slot,name);
        else{
            env.invoke('clear_symsetentry',slot,1);
            env.invoke(slot?'init_rogue_symbols':'init_primary_symbols');
        }
        changed=true;
    }
    const sharedBoulder=slots[0][boulder]===slots[1][boulder] && slots[0][boulder]!==defaultBoulder?slots[0][boulder]:0;
    if(!importing && sharedBoulder)display.boulderCodePoint=sharedBoulder;
    for(const [slot,table] of slots.entries()){
        const field=overrideFields[slot];
        if(importing){
            const desired=overrides[slot];
            for(let sym=0;sym<layout.SYM_MAX;sym++)if(table[sym]!==desired[sym]){
                table[sym]=desired[sym];
                changed=true;
            }
        }else{
            for(let sym=0;sym<layout.SYM_MAX;sym++)if(table[sym] && (sym!==boulder || !sharedBoulder)){
                const symbol=symbolNames[sym];
                if(!symbol)throw Error('Unknown symbol override '+sym);
                (display[field]??=[]).push({symbol,codePoint:table[sym]});
            }
        }
    }
    return transferCustomGlyphs(env,display,importing) || changed;
}
