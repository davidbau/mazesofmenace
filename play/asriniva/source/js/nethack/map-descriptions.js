import { gameGlobals, enums } from './livesnap-state.js';
import { createNativeRecordViews } from './native/record-views.js';
import layouts from '../wasm/tu-layouts.json' with {type:'json'};

export const mapDescriptionExtension='ai.mazesofmenace.phase2.map-descriptions.v1';
const display=layouts.detect;
const room=display.GLYPH_CMAP_A_OFF+display.S_room-display.S_ndoor;
const darkRoom=display.GLYPH_CMAP_A_OFF+display.S_darkroom-display.S_ndoor;

function state(env) {
    if(!env.landmarks){
        const G=gameGlobals(env);
        env.landmarks={levels:new Map(),colors:new Map(enums.color.map(c=>[c.key,c])),symbols:new Map(),
            drawingPositions:new Uint8Array(80*21),hero:G('u','struct you'),dungeons:G('svd').dungeons,
            symbolsShown:G('gs').showsyms,views:createNativeRecordViews(env)};
    }
    return env.landmarks;
}

// A command checkpoint can retain these maps. Rows are replaced as whole records.
function writableLevels(s) {
    if (s.shared) {
        s.levels = new Map([...s.levels].map(([id,rows]) => [id,new Map(rows)]));
        s.shared = false;
    }
    return s.levels;
}

function currentLevel(s){
    const z=s.hero.uz;
    return 'level:'+(s.dungeons[z.dnum].ledger_start+z.dlevel);
}

function symbol(env,s,name) {
    if(!s.symbols.has(name)){
        const at=env.resolve('match_sym')(env.services.literal(name));
        const sym=at?s.views.record('struct symparse',env.address(at)):null;
        if(!sym||sym.range!==2||env.memory.readString(sym.name)!==name)throw TypeError('Unknown map symbol '+name);
        s.symbols.set(name,sym.idx);
    }
    return s.symbols.get(name);
}

export function namedMapColor(env,color) {
    if(typeof color!=='string' || /^\d|\0/.test(color))return -1;
    return env.resolve('match_str2clr')(env.services.literal(color),1);
}

function change(env,levelId,spec,replace,preserveColor){
    const {x,y,text,glyph}=spec,s=state(env);
    let color=spec.color;
    if(!Number.isInteger(x)||x<1||x>79||!Number.isInteger(y)||y<0||y>20)throw TypeError('Invalid map-description position');
    const id=80*y+x;
    const prev=s.levels.get(levelId)?.get(id);
    if(!replace&&prev)throw TypeError('Duplicate map description');
    if(text===null&&replace){
        if(glyph!=null||color!=null)throw TypeError('Cleared map descriptions cannot have a glyph or color');
        return !!prev && writableLevels(s).get(levelId).delete(id);
    }
    if(typeof text!=='string'||text.length<1||text.length>160||/[\0\r\n]/.test(text))throw TypeError('Invalid map description text');
    if(glyph!=null&&!(typeof glyph==='string'&&glyph.length===1&&/^[!-~]$/.test(glyph))){
        if(typeof glyph!=='string'||!glyph.startsWith('S_'))throw TypeError('Invalid map glyph');
        symbol(env,s,glyph);
    }
    if(color!=null){
        let entry=s.colors.get(color);
        if(!entry){
            const index=namedMapColor(env,color);
            entry=enums.color.find(c=>c.cIndex===index);
            if(!entry)throw TypeError('Invalid map color '+color);
            if(preserveColor)s.colors.set(color,entry);
        }
        if(!preserveColor)color=entry.key;
    }
    if(prev?.text===text&&prev.glyph===(glyph??undefined)
        && (preserveColor ? prev.color===(color??undefined) : s.colors.get(prev.color)===s.colors.get(color)))return false;
    const levels=writableLevels(s);
    let level=levels.get(levelId);
    if(!level){level=new Map();levels.set(levelId,level);}
    // A superset across levels and undo branches avoids a level lookup for most cells.
    if(glyph!=null||color!=null)s.drawingPositions[id]=1;
    level.set(id,{position:[x,y],text,...glyph!=null&&{glyph},...color!=null&&{color}});
    return true;
}

export function setMapDescription(env,spec,{replace=false,refresh=false}={}) {
    // A replacement without a repaint moves an existing row during a permutation.
    const changed=change(env,currentLevel(state(env)),spec,replace,replace&&!refresh);
    // The logical drawn glyph is unchanged. Repaint even when the display
    // buffer sees the same glyph, without rerolling a hallucinated actor.
    if(changed&&refresh)env.resolve('row_refresh')(spec.x,spec.x,spec.y);
    return changed;
}

export function getMapDescription(env,x,y) {
    const s=env.landmarks;
    return s?.levels.get(currentLevel(s))?.get(y*80+x);
}

export function captureMapDescriptions(env) {
    const saved = env.landmarks;
    const levels = saved?.levels;
    if (saved) saved.shared = true;
    return () => {
        if (saved) {
            saved.levels = levels;
            saved.shared = true;
        }
        env.landmarks = saved;
    };
}

export function forgetMapDescriptions(env,levelId) {
    const s=env.landmarks;
    if(s?.levels.has(levelId))writableLevels(s).delete(levelId);
}

export function readMapDescriptions(env,levelId) {
    const rows=env.landmarks?.levels.get(levelId);
    if(rows?.size)return {descriptions:structuredClone([...rows.entries()].sort(([a],[b])=>a-b).map(([,row])=>row))};
}

export function installMapDescriptions(env,parts) {
    for(const part of parts){
        const data=part.extensions?.[mapDescriptionExtension];
        if(!data)continue;
        forgetMapDescriptions(env,part.levelId);
        for(const {position:[x,y],...row} of data.descriptions)change(env,part.levelId,{x,y,...row},false,true);
    }
}

export function descriptionDrawing(env,x,y,glyphInfo){
    const frame=env.extensionFrameLandmarks,position=80*y+x;
    const animated=frame?.has(position);
    const s=env.landmarks;
    if(!s||(!animated&&!s.drawingPositions[position]))return;
    const row=animated?frame.get(position):s.levels.get(currentLevel(s))?.get(position);
    if(!row||(!row.glyph&&!row.color))return;
    if(!animated){
        const glyph=typeof glyphInfo==='number'?env.memory.view.getInt32(glyphInfo,true):glyphInfo.glyph;
        const bg=env.resolve('back_to_glyph')(x,y);
        if(glyph!==bg&&!(glyph===darkRoom&&bg===room))return;
    }
    const out={};
    if(row.glyph)out.ch=row.glyph.length===1?row.glyph.charCodeAt(0):s.symbolsShown[symbol(env,s,row.glyph)];
    if(row.color)out.color=s.colors.get(row.color).cIndex;
    return out;
}
