// Map the measured display ABI to the ruleset's portable glyph vocabulary.
import layouts from '../wasm/tu-layouts.json' with {type:'json'};
import { enums, enumIndex, enumKey } from './livesnap-state.js';

const c = Object.assign({}, ...Object.values(layouts));
const numbers = new Map();
const glyphs = [];
function signature(record) {
    // Omitted, null and false optional attributes describe the same glyph.
    const keys=Object.keys(record).filter(k=>record[k]!=null && record[k]!==false);
    return JSON.stringify(record,keys.concat(Object.keys(record.detail??{})).sort());
}
function register(number, record) {
    // Internal maps share descriptors. JSON serialization gives callers independent cells.
    Object.freeze(record.detail);
    glyphs[number] = Object.freeze(record);
    numbers.set(signature(record), number);
}
const terrain=(n, i, wallSet)=>register(n,{kind:'terrain',symbol:enumKey('mapSymbol',i),...wallSet&&{wallSet}});
function objects(base,i,detail){
    register(c[base+'_OFF']+i,{kind:'object',detail});
    register(c[base+'_PILETOP_OFF']+i,{kind:'object',detail,pileTop:true});
}
for(const {key:species,cIndex:i} of enums.monster){
    objects('GLYPH_BODY',i,{kind:'corpse',species});
    for(const [gender,tag] of [['male','MALE'],['female','FEM']]){
        for(const [type,presentation] of [['MON','normal'],['PET','pet'],['RIDDEN','ridden'],['DETECT','detected']])
            register(c['GLYPH_'+type+'_'+tag+'_OFF']+i,{kind:'monster',species,gender,presentation});
        objects('GLYPH_STATUE_'+tag,i,{kind:'statue',species,gender});
    }
}
// Generic object IDs equal their class numbers. Register classes last for export, keeping older input aliases.
for(const [group,kind] of [['object','object'],['objectAppearance','appearance'],['objectClass','object class']]){
    for(const {key,cIndex} of enums[group]){
        const detail={kind,[kind==='object class'?'objectClass':kind]:key};
        objects('GLYPH_OBJ',cIndex,detail);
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

export function glyphRecord(number) {
    const offset=number-c.GLYPH_SWALLOW_OFF;
    if(offset>=0&&offset<enums.monster.length*8)return {kind:'swallow',species:enumKey('monster',offset>>3),symbol:enumKey('mapSymbol',c.S_sw_tl+(offset&7))};
    const record=glyphs[number===-1?c.GLYPH_UNEXPLORED_OFF:number];
    if(!record)throw Error('Unrepresentable remembered glyph '+number);
    return record;
}
export function glyphNumber(record) {
    if(record.kind==='unexplored' && Object.keys(record).length===1)return c.GLYPH_UNEXPLORED_OFF;
    if(record.kind==='swallow'){
        const symbol=enumIndex('mapSymbol',record.symbol);
        if(symbol<c.S_sw_tl||symbol>c.S_sw_br)throw Error('Unknown swallowed glyph');
        return c.GLYPH_SWALLOW_OFF+enumIndex('monster',record.species)*8+symbol-c.S_sw_tl;
    }
    const number=numbers.get(signature(record));
    if(number===undefined)throw Error('Unsupported remembered glyph '+JSON.stringify(record));
    return number;
}
