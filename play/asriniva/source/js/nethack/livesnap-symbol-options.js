import { transferCustomGlyphs } from './livesnap-custom-glyphs.js';
import layouts from '../wasm/tu-layouts.json' with {type:'json'};
import { createNativeRecordViews } from './native/record-views.js';
import { gameGlobals } from './livesnap-state.js';

const L=layouts.symbols, boulder=L.SYM_OFF_X+L.SYM_BOULDER;
const overrideFields=['primarySymbolOverrides','rogueSymbolOverrides'];
const tables=new WeakMap();

function symbolNames(env){
    if(!tables.has(env)){
        const names=new Map(),views=createNativeRecordViews(env),base=env.requireGlobal('loadsyms');
        for(let n=0;n<L.loadsymsCount;n++){
            const row=views.record('struct symparse',base+n*L.symparseSize);
            if(row.name && row.range!==L.SYM_CONTROL)names.set(row.idx,env.memory.readString(row.name));
        }
        tables.set(env,names);
    }
    return tables.get(env);
}

// init_*_symbols uses get_othersym() for these six slots. Clear the prior
// set's fallback bytes and overrides before it builds the new named base.
export function prepareSymbolSet(env,slot,name){
    const G=gameGlobals(env),current=G('gs').symset[slot].name;
    const over=slot?G('go').ov_rogue_syms:G('go').ov_primary_syms;
    const base=slot?G('gr').rogue_syms:G('gp').primary_syms;
    let reload=(current?env.memory.readString(current):null)!==(name??null);
    for(let n=L.SYM_OFF_X;n<L.SYM_MAX;n++)if(over[n])reload=true;
    if(reload)for(let n=L.SYM_OFF_X;n<L.SYM_MAX;n++)base[n]=over[n]=0;
    return reload;
}

export function transferSymbolOptions(env,display,writing){
    const go=gameGlobals(env)('go'), slots=[go.ov_primary_syms,go.ov_rogue_syms];
    const shared=slots[0][boulder]===slots[1][boulder]?slots[0][boulder]:0;
    if(!writing && shared && shared!==96)display.boulderCodePoint=shared;
    let changed=false;
    for(const [slot,table] of slots.entries()){
        const field=overrideFields[slot];
        if(writing){
            const desired=new Uint8Array(L.SYM_MAX);
            if(display.boulderCodePoint!=null && display.boulderCodePoint!==96)desired[boulder]=display.boulderCodePoint;
            const seen=new Set();
            for(const {symbol,codePoint} of display[field]??[]){
                const entry=env.resolve('match_sym')(env.services.literal(symbol));
                const row=entry && createNativeRecordViews(env).record('struct symparse',env.address(entry));
                if(!row || symbolNames(env).get(row.idx)!==symbol || seen.has(symbol))
                    throw Error('Invalid or duplicate symbol override '+symbol);
                desired[row.idx]=codePoint;
                seen.add(symbol);
            }
            for(let n=0;n<L.SYM_MAX;n++)if(table[n]!==desired[n]){
                table[n]=desired[n];
                changed=true;
            }
        }else{
            for(let n=0;n<L.SYM_MAX;n++)if(table[n] && (n!==boulder || !shared || shared===96)){
                const symbol=symbolNames(env).get(n);
                if(!symbol)throw Error('Unknown symbol override '+n);
                (display[field]??=[]).push({symbol,codePoint:table[n]});
            }
        }
    }
    return transferCustomGlyphs(env,display,writing) || changed;
}
