// Map the measured display ABI to the ruleset's portable glyph vocabulary.
import layouts from '../wasm/tu-layouts.json' with {type:'json'};
import { enums, enumKey } from './livesnap-state.js';

const {detect:offsets, symbols, artifact} = layouts;
const numbers = new Map();
const glyphs = [];
// The closed glyph schema permits only scalar fields and one object detail.
// Enum labels contain no NUL. Absent and null fields share an empty slot,
// and an omitted pile marker means false.
function signature(row) {
    const detail=row.detail??row;
    return [row.kind,detail.kind,detail.species,detail.object,detail.appearance,detail.objectClass,detail.trap,detail.level,
        detail.symbol,detail.gender,detail.presentation,detail.wallSet,detail.altarAlignment,row.pileTop||''].join('\0');
}
function register(number, record) {
    // Internal maps share descriptors. JSON serialization gives callers independent cells.
    Object.freeze(record.detail);
    glyphs[number] = Object.freeze(record);
    numbers.set(signature(record), number);
}
const terrain=(number, i, wallSet)=>register(number,{kind:'terrain',symbol:enumKey('mapSymbol',i),...wallSet&&{wallSet}});
function objects(base,i,detail){
    register(offsets[base+'_OFF']+i,{kind:'object',detail});
    register(offsets[base+'_PILETOP_OFF']+i,{kind:'object',detail,pileTop:true});
}
for(const {key:species,cIndex:i} of enums.monster){
    for(let j=0;j<8;j++)register(offsets.GLYPH_SWALLOW_OFF+8*i+j,{kind:'swallow',species,symbol:enumKey('mapSymbol',symbols.S_sw_tl+j)});
    objects('GLYPH_BODY',i,{kind:'corpse',species});
    for(const [gender,tag] of [['male','MALE'],['female','FEM']]){
        for(const [type,presentation] of [['MON','normal'],['PET','pet'],['RIDDEN','ridden'],['DETECT','detected']])
            register(offsets['GLYPH_'+type+'_'+tag+'_OFF']+i,{kind:'monster',species,gender,presentation});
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
    if(i===0)terrain(offsets.GLYPH_CMAP_STONE_OFF,i);
    else if(i<=offsets.S_trwall){
        for(const [tag,name] of [['MAIN','main'],['MINES','Mines'],['GEH','Gehennom'],['KNOX','Fort Ludios'],['SOKO','Sokoban']])
            terrain(offsets['GLYPH_CMAP_'+tag+'_OFF']+i-offsets.S_vwall,i,name);
    } else if(i<offsets.S_altar)terrain(offsets.GLYPH_CMAP_A_OFF+i-offsets.S_ndoor,i);
    else if(i>=offsets.S_grave&&i<offsets.S_arrow_trap)terrain(offsets.GLYPH_CMAP_B_OFF+i-offsets.S_grave,i);
    else if(i>=offsets.S_digbeam&&i<=offsets.S_goodpos)terrain(offsets.GLYPH_CMAP_C_OFF+i-offsets.S_digbeam,i);
}
for(const [i,alignment] of ['unaligned','chaotic','neutral','lawful',null].entries())
    register(offsets.GLYPH_ALTAR_OFF+i,{kind:'terrain',symbol:'altar',...alignment&&{altarAlignment:alignment}});
for(const {cIndex:i,key:trap} of enums.trap)if(i)register(artifact.GLYPH_TRAP_OFF+i-1,{kind:'trap',trap});
for(let level=0;level<6;level++)register(offsets.GLYPH_WARNING_OFF+level,{kind:'warning',level});
register(offsets.GLYPH_INVIS_OFF,{kind:'invisible monster'});
register(offsets.GLYPH_UNEXPLORED_OFF,{kind:'unexplored'});
register(offsets.GLYPH_NOTHING_OFF,{kind:'nothing'});

export function glyphRecord(number) {
    const record=glyphs[number===-1?offsets.GLYPH_UNEXPLORED_OFF:number];
    if(!record)throw Error('Unrepresentable remembered glyph '+number);
    return record;
}
export function glyphNumber(record) {
    const number=numbers.get(signature(record));
    if(number===undefined)throw Error('Unsupported remembered glyph '+JSON.stringify(record));
    return number;
}
