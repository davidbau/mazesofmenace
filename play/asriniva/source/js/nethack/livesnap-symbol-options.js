import { loadSymbolSet, transferCustomGlyphs } from './livesnap-custom-glyphs.js';
import layouts from '../wasm/tu-layouts.json' with {type:'json'};
import { loadsyms } from '../ported/symbols.js';

const L=layouts.symbols, boulder=L.SYM_OFF_X+L.SYM_BOULDER;
// Use the same field and optional class offset as the native loadsyms initializer.
const symbolNames=[];
export const terrainSymbols=new Map();
for(const {range,idx,name} of loadsyms){
    if(!name || range==='SYM_CONTROL')continue;
    const [field,offset]=idx.split(' + '), index=L[field]+(offset?L[offset]:0);
    symbolNames[index]=name;
    if(range==='SYM_PCHAR')terrainSymbols.set(name,index);
}

export function transferSymbolOptions(env,display,writing){
    const G=env.globals, slots=[G.go.ov_primary_syms,G.go.ov_rogue_syms];
    let changed=false;
    const shared=slots[0][boulder];
    if(!writing && shared && shared!==96 && shared===slots[1][boulder])display.boulderCodePoint=shared;
    for(const [slot,table] of slots.entries()){
        const prefix=slot?'rogue':'primary', key=prefix+'SymbolSet', field=prefix+'SymbolOverrides';
        const p=G.gs.symset[slot].name,current=p?env.memory.readString(p):null;
        if(!writing){
            if(p)display[key]=current;
            for(let n=0;n<L.SYM_MAX;n++)if(table[n] && (n!==boulder || !display.boulderCodePoint)){
                const symbol=symbolNames[n];
                if(!symbol)throw Error('Unknown symbol override '+n);
                (display[field]??=[]).push({symbol,codePoint:table[n]});
            }
            continue;
        }
        const name=display[key]??null;
        let reload=current!==name;
        for(let n=L.SYM_OFF_X;n<L.SYM_MAX;n++)if(table[n])reload=true;
        if(reload){
            // init_*_symbols reads the previous fallback bytes through get_othersym().
            const base=slot?G.gr.rogue_syms:G.gp.primary_syms;
            for(let n=L.SYM_OFF_X;n<L.SYM_MAX;n++)base[n]=table[n]=0;
            if(name===null){
                env.invoke('clear_symsetentry',slot,1);
                env.invoke(slot?'init_rogue_symbols':'init_primary_symbols');
            }else{
                if(!name || name.includes('\0'))throw Error('Unknown symbol set '+name);
                loadSymbolSet(env,slot,name);
            }
            changed=true;
        }
        const overrides=[];
        for(const {symbol,codePoint} of display[field]??[]){
            const index=symbolNames.indexOf(symbol);
            if(index<0 || overrides[index]!=null)throw Error('Invalid or duplicate symbol override '+symbol);
            overrides[index]=codePoint;
        }
        if(display.boulderCodePoint!==96)overrides[boulder]??=display.boulderCodePoint;
        for(let n=0;n<L.SYM_MAX;n++){
            const value=overrides[n]??0;
            if(table[n]!==value){
                table[n]=value;
                changed=true;
            }
        }
    }
    return transferCustomGlyphs(env,display,writing) || changed;
}
