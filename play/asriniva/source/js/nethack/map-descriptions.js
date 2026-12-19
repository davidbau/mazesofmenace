import { colornames } from '../ported/coloratt.js';
import { snap } from './livesnap-extensions.js';
import { enums, inMap } from './livesnap-state.js';
import { terrainSymbols } from './livesnap-symbol-options.js';
import { glyphNumber } from './livesnap-glyph.js';

export const ground = symbol => glyphNumber({kind:'terrain',symbol});
const room=ground('floor of a room'), darkRoom=ground('dark part of a room');

export function shownLandmark(env,x,y,glyph,row) {
    if(!row)return null;
    const bg=env.resolve('back_to_glyph')(x,y);
    return glyph===bg || (glyph===darkRoom && bg===room) ? row : null;
}

function state(env) {
    if(!env.landmarks){
        const G=env.globals;
        env.landmarks={levels:new Map(),draw:descriptionDrawing.bind(null,env),
            drawingPositions:new Uint8Array(80*21),hero:G.u,dungeons:G.svd.dungeons,
            symbolsShown:G.gs.showsyms};
    }
    return env.landmarks;
}

// A checkpoint shares the directory. Copy an individual level only when editing it.
function writableLevels(s) {
    if (s.shared === s.levels) s.levels = new Map(s.levels);
    return s.levels;
}

function currentLevel(s){
    const z=s.hero.uz;
    return 'level:'+(s.dungeons[z.dnum].ledger_start+z.dlevel);
}

// Match the names and aliases accepted by match_str2clr, without its numeric fallback.
const key = name => name.toLowerCase().replace(/[ _-]/g,'');
const colors = new Map();
for(const {name,color} of colornames)
    if(name)colors.set(key(name),enums.color.find(c=>c.cToken===color));

export function namedMapColor(name) {
    if(typeof name==='string' && /^[a-zA-Z _-]+$/.test(name))return colors.get(key(name));
}

export function validateDescription({text,glyph,color}) {
    if(typeof text!=='string'||!text.length||text.length>160||/[\0\r\n]/.test(text))throw TypeError('Invalid map description text');
    if(glyph!=null && !(typeof glyph==='string' && (/^[!-~]$/.test(glyph)||terrainSymbols.has(glyph))))
        throw TypeError(typeof glyph==='string' && glyph.startsWith('S_')?'Unknown map symbol '+glyph:'Invalid map glyph');
    if(color==null)return;
    const entry=namedMapColor(color);
    if(!entry)throw TypeError('Invalid map color '+color);
    return entry;
}

function change(env,levelId,spec,replace,preserveColor){
    const {x,y,text,glyph}=spec,s=state(env);
    let color=spec.color;
    if(!inMap(x,y))throw TypeError('Invalid map-description position');
    const id=80*y+x;
    let level=s.levels.get(levelId);
    const prev=level?.get(id);
    if(!replace&&prev)throw TypeError('Duplicate map description');
    if(text===null&&replace){
        if(glyph!=null||color!=null)throw TypeError('Cleared map descriptions cannot have a glyph or color');
        if(!prev)return false;
    }else{
        const entry=validateDescription(spec);
        if(!preserveColor)color=entry?.key;
        if(prev?.text===text&&prev.glyph===(glyph??undefined)
            && (preserveColor ? prev.color===(color??undefined) : namedMapColor(prev.color)===entry))return false;
    }
    const levels=writableLevels(s);
    if(!level || level===s.shared?.get(levelId))levels.set(levelId,level=new Map(level));
    if(text===null)return level.delete(id);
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
    if (saved) saved.shared = levels;
    return () => {
        if (saved) saved.levels = saved.shared = levels;
        env.landmarks = saved;
    };
}

export function forgetMapDescriptions(env,levelId) {
    const s=env.landmarks;
    if(s?.levels.has(levelId))writableLevels(s).delete(levelId);
}

export function readMapDescriptions(env,levelId) {
    const rows=env.landmarks?.levels.get(levelId);
    // Edits replace whole rows. Only the ordering array is private to each save.
    if(rows?.size)return {[snap.descriptions]:{descriptions:[...rows.values()].sort(({position:a},{position:b})=>a[1]-b[1]||a[0]-b[0])}};
}

export function installMapDescriptions(env,parts) {
    for(const part of parts){
        const data=part.extensions?.[snap.descriptions];
        if(!data)continue;
        forgetMapDescriptions(env,part.levelId);
        for(const {position:[x,y],...row} of data.descriptions)change(env,part.levelId,{x,y,...row},false,true);
    }
}

function descriptionDrawing(env,x,y,glyphInfo){
    const frame=env.extensionFrameLandmarks,position=80*y+x;
    const animated=frame?.has(position);
    const s=env.landmarks;
    if(!s||(!animated&&!s.drawingPositions[position]))return;
    const row=animated?frame.get(position):s.levels.get(currentLevel(s))?.get(position);
    if(!row||(!row.glyph&&!row.color))return;
    if(!animated){
        const glyph=typeof glyphInfo==='number'?env.memory.view.getInt32(glyphInfo,true):glyphInfo.glyph;
        if(!shownLandmark(env,x,y,glyph,row))return;
    }
    const out={};
    if(row.glyph)out.ch=row.glyph.length===1?row.glyph.charCodeAt(0):s.symbolsShown[terrainSymbols.get(row.glyph)];
    if(row.color)out.color=namedMapColor(row.color).cIndex;
    return out;
}
