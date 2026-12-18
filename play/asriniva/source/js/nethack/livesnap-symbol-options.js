import { loadSymbolSet, transferCustomGlyphs } from './livesnap-custom-glyphs.js';
import layouts from '../wasm/tu-layouts.json' with {type:'json'};
import { loadsyms } from '../ported/symbols.js';

const L=layouts.symbols, boulder=L.SYM_OFF_X+L.SYM_BOULDER;
const overrideFields=['primarySymbolOverrides','rogueSymbolOverrides'];
// Use the same field and optional class offset as the native loadsyms initializer.
const symbolNames=[];
export const terrainSymbols=new Map();
for(const {range,idx,name} of loadsyms){
    if(!name || range==='SYM_CONTROL')continue;
    const [field,offset]=idx.split(' + '), index=L[field]+(offset?L[offset]:0);
    symbolNames[index]=name;
    if(range==='SYM_PCHAR')terrainSymbols.set(name,index);
}

const symbolSets=['primarySymbolSet','rogueSymbolSet'];
export function transferSymbolOptions(env,display,writing){
    const G=env.globals, slots=[G.go.ov_primary_syms,G.go.ov_rogue_syms];
    let changed=false;
    for(const [slot,key] of symbolSets.entries()){
        const p=G.gs.symset[slot].name,current=p?env.memory.readString(p):null;
        if(!writing){
            if(p)display[key]=current;
            continue;
        }
        // init_*_symbols uses get_othersym() for these six slots. Clear the prior
        // set's fallback bytes and overrides before it builds the new named base.
        const name=display[key],over=slots[slot];
        let reload=current!==(name??null);
        for(let n=L.SYM_OFF_X;n<L.SYM_MAX;n++)if(over[n])reload=true;
        if(!reload)continue;
        const base=slot?G.gr.rogue_syms:G.gp.primary_syms;
        for(let n=L.SYM_OFF_X;n<L.SYM_MAX;n++)base[n]=over[n]=0;
        if(name)loadSymbolSet(env,slot,name);
        else{
            env.invoke('clear_symsetentry',slot,1);
            env.invoke(slot?'init_rogue_symbols':'init_primary_symbols');
        }
        changed=true;
    }
    const shared=slots[0][boulder]===slots[1][boulder]?slots[0][boulder]:0;
    if(!writing && shared && shared!==96)display.boulderCodePoint=shared;
    for(const [slot,table] of slots.entries()){
        const field=overrideFields[slot];
        if(writing){
            const desired=new Uint8Array(L.SYM_MAX);
            if(display.boulderCodePoint!=null && display.boulderCodePoint!==96)desired[boulder]=display.boulderCodePoint;
            const seen=new Set();
            for(const {symbol,codePoint} of display[field]??[]){
                const index=symbolNames.indexOf(symbol);
                if(index<0 || seen.has(symbol))
                    throw Error('Invalid or duplicate symbol override '+symbol);
                desired[index]=codePoint;
                seen.add(symbol);
            }
            for(let n=0;n<L.SYM_MAX;n++)if(table[n]!==desired[n]){
                table[n]=desired[n];
                changed=true;
            }
        }else{
            for(let n=0;n<L.SYM_MAX;n++)if(table[n] && (n!==boulder || !shared || shared===96)){
                const symbol=symbolNames[n];
                if(!symbol)throw Error('Unknown symbol override '+n);
                (display[field]??=[]).push({symbol,codePoint:table[n]});
            }
        }
    }
    return transferCustomGlyphs(env,display,writing) || changed;
}
