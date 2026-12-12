// Map the measured display ABI to the ruleset's portable glyph vocabulary.
import layouts from '../wasm/tu-layouts.json' with {type:'json'};
import { enums } from './livesnap-state.js';

export const reflectionBacking = 'org.nethack.reflection-backing-glyphs';

const c = Object.assign({}, ...Object.values(layouts));
const numbers = new Map();
const glyphs = new Map();
function signature(record) {
    return JSON.stringify(record, Object.keys(record).concat(Object.keys(record.detail ?? {})).sort());
}
function register(number, record) {
    // Internal maps share descriptors. JSON serialization gives callers independent cells.
    Object.freeze(record.detail);
    glyphs.set(number, Object.freeze(record));
    numbers.set(signature(record), number);
}
const terrain=(n, i, wallSet)=>register(n,{kind:'terrain',symbol:enums.mapSymbol.find(v=>v.cIndex===i).key,...wallSet&&{wallSet}});
for(const {key:species,cIndex:i} of enums.monster){
    for(const [type,presentation] of [['MON','normal'],['PET','pet'],['RIDDEN','ridden'],['DETECT','detected']]){
        for(const gender of ['male','female']){
            register(c['GLYPH_'+type+'_'+(gender==='male'?'MALE':'FEM')+'_OFF']+i,{kind:'monster',species,gender,presentation});
        }
    }
    for(const pile of [false,true]){
        const suffix=pile?'_PILETOP_OFF':'_OFF', extra=pile?{pileTop:true}:{};
        register(c['GLYPH_BODY'+suffix]+i,{kind:'object',detail:{kind:'corpse',species},...extra});
        for(const gender of ['male','female']){
            register(c['GLYPH_STATUE_'+(gender==='male'?'MALE':'FEM')+suffix]+i,{kind:'object',detail:{kind:'statue',species,gender},...extra});
        }
    }
}
// Generic object IDs equal their class numbers. Register classes last for export, keeping older input aliases.
for(const [group,kind] of [['object','object'],['objectAppearance','appearance'],['objectClass','object class']]){
    for(const {key,cIndex} of enums[group]){
        const detail={kind,[kind==='object class'?'objectClass':kind]:key};
        register(c.GLYPH_OBJ_OFF+cIndex,{kind:'object',detail});
        register(c.GLYPH_OBJ_PILETOP_OFF+cIndex,{kind:'object',detail,pileTop:true});
    }
}
for(const {cIndex:i} of enums.mapSymbol){
    if(i===0)terrain(c.GLYPH_CMAP_STONE_OFF,i);
    else if(i<=c.S_trwall){
        for(const [tag,name] of [['MAIN','main'],['MINES','Mines'],['GEH','Gehennom'],['KNOX','Fort Ludios'],['SOKO','Sokoban']])
            terrain(c['GLYPH_CMAP_'+tag+'_OFF']+i-c.S_vwall,i,name);
    } else if(i<c.S_altar)terrain(c.GLYPH_CMAP_A_OFF+i-c.S_ndoor,i);
    else if(i>=c.S_grave&&i<c.S_arrow_trap)terrain(c.GLYPH_CMAP_B_OFF+i-c.S_grave,i);
    else if(i>=c.S_digbeam&&i<=c.S_goodpos)terrain(c.GLYPH_CMAP_C_OFF+i-c.S_digbeam,i);
}
for(const [i,alignment] of ['unaligned','chaotic','neutral','lawful',null].entries())
    register(c.GLYPH_ALTAR_OFF+i,{kind:'terrain',symbol:'altar',...alignment&&{altarAlignment:alignment}});
for(const {cIndex:i,key:trap} of enums.trap)if(i)register(c.GLYPH_TRAP_OFF+i-1,{kind:'trap',trap});
for(let level=0;level<6;level++)register(c.GLYPH_WARNING_OFF+level,{kind:'warning',level});
register(c.GLYPH_INVIS_OFF,{kind:'invisible monster'});
register(c.GLYPH_UNEXPLORED_OFF,{kind:'unexplored'});
register(c.GLYPH_NOTHING_OFF,{kind:'nothing'});

const swallowSymbols=enums.mapSymbol.filter(row=>row.key.startsWith('swallow ')).sort((a,b)=>a.cIndex-b.cIndex);

export function glyphRecord(number) {
    const offset=number-c.GLYPH_SWALLOW_OFF;
    if(offset>=0&&offset<enums.monster.length*8)return {kind:'swallow',species:enums.monster[offset>>3].key,symbol:swallowSymbols[offset&7].key};
    const record=glyphs.get(number===-1?c.GLYPH_UNEXPLORED_OFF:number);
    if(!record)throw Error('Unrepresentable remembered glyph '+number);
    return record;
}
export function glyphNumber(record) {
    if(record.kind==='unexplored' && Object.keys(record).length===1)return c.GLYPH_UNEXPLORED_OFF;
    if(record.kind==='swallow'){
        const symbol=swallowSymbols.findIndex(row=>row.key===record.symbol),species=enums.monster.find(row=>row.key===record.species);
        if(symbol<0||!species)throw Error('Unknown swallowed glyph');
        return c.GLYPH_SWALLOW_OFF+species.cIndex*8+symbol;
    }
    const value={...record};
    if(!value.pileTop)delete value.pileTop;
    if(!value.wallSet)delete value.wallSet;
    if(!value.altarAlignment)delete value.altarAlignment;
    const number=numbers.get(signature(value));
    if(number===undefined)throw Error('Unsupported remembered glyph '+JSON.stringify(record));
    return number;
}
