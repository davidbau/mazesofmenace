import { setMapDescription } from './map-descriptions.js';
import { AIR, CLOUD, COLNO, DBWALL, DOOR, HWALL, ICE, INVALID_TYPE, IRONBARS, LAVAPOOL, LAVAWALL,
    ROWNO, SDOOR, TREE, W_NONDIGGABLE, W_NONPASSWALL } from '../const.js';

const desNames = ['door','engraving','exclusion','feature','ladder','level_flags','level_init','levregion',
    'map','map_description','monster','non_diggable','non_passwall','object','region','stair','teleport_region','terrain','trap'];
const entityMethod = name => name === 'object' || name === 'monster';
// Gameplay installs the three callback methods after the simple des operations.
// Trap and map descriptions have their own runtime actions.
const placements = ['object','monster','region'];
const runtimeNames = desNames
    .filter(name => name !== 'trap' && name !== 'map_description' && !placements.includes(name))
    .concat(placements);
const selections = new WeakMap();
const LEVEL_ENTRY_PREFIX = 'level:';
// Stands for the operation's area. No des argument starts with a NUL.
const AREA_ARGUMENT = '\0area';
// Copies one argument now, before the module can change it. A resolved area travels beside the copy.
function builderArgument(value) {
    if (selections.has(value)) return AREA_ARGUMENT;
    if (value === null || value === undefined) return null;
    if (typeof value === 'string' || typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value))) return value;
    if (Array.isArray(value)) return value.map(builderArgument);
    if (typeof value !== 'object') throw new TypeError('Unsupported level builder argument: ' + typeof value);
    return Object.fromEntries(Object.entries(value).map(([key,v]) => [key,builderArgument(v)]));
}

// sel_set_ter() does more for these types than set the square.
const SPECIAL_TERRAIN = new Set([AIR,CLOUD,DOOR,ICE,SDOOR]);

// Runs the common terrain operations on the native level without a Lua call.
// Returns undefined for any other form, which then goes through Lua.
function applyDirect(env,op) {
    const {args,area} = op, {gc,gx,gy} = env.globals;
    if (!gc.coder || gc.coder.croom) return;
    const {locations} = env.globals.svl.level;
    const onMap = (x,y) => Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0
        && x + gx.xstart > 0 && x + gx.xstart < COLNO && y + gy.ystart >= 0 && y + gy.ystart < ROWNO;
    if (op.name === 'selection.area') {
        const [x1,y1,x2,y2] = args;
        if (args.length !== 4 || !onMap(x1,y1) || !onMap(x2,y2) || x1 > x2 || y1 > y2) return;
        return {value:[x1 + gx.xstart,y1 + gy.ystart,x2 + gx.xstart,y2 + gy.ystart]};
    }
    if (op.name === 'terrain') {
        const [x,y,symbol] = args;
        if (args.length !== 3 || !onMap(x,y) || typeof symbol !== 'string') return;
        const type = env.resolve('check_mapchr')(env.services.literal(symbol));
        if (type === INVALID_TYPE || SPECIAL_TERRAIN.has(type)) return;
        if (!env.resolve('set_levltyp')(x + gx.xstart,y + gy.ystart,type)) return {};
        if (type === HWALL || type === IRONBARS) locations[x + gx.xstart][y + gy.ystart].horizontal = 1;
        return {};
    }
    const property = {non_diggable:W_NONDIGGABLE,non_passwall:W_NONPASSWALL}[op.name];
    if (property && (!args.length || (args.length === 1 && args[0] === AREA_ARGUMENT))) {
        const [lx,ly,hx,hy] = area ?? [0,0,COLNO - 1,ROWNO - 1];
        for (let x = Math.max(1,lx); x <= hx; x++) for (let y = ly; y <= hy; y++) {
            const square = locations[x][y], {typ} = square;
            if (typ <= DBWALL || typ === TREE || typ === IRONBARS) square.flags |= property;
        }
        return {};
    }
    if (op.name === 'region' && args.length === 2 && args[0] === AREA_ARGUMENT && ['lit','unlit'].includes(args[1])) {
        // Light also reaches the squares around the area, as in lspo_region().
        const lit = Number(args[1] === 'lit'), [lx,ly,hx,hy] = area;
        for (let x = Math.max(1,lx - lit); x <= Math.min(COLNO - 1,hx + lit); x++)
            for (let y = Math.max(0,ly - lit); y <= Math.min(ROWNO - 1,hy + lit); y++) {
                const square = locations[x][y];
                square.lit = lit || square.typ === LAVAPOOL || square.typ === LAVAWALL ? 1 : 0;
            }
        return {};
    }
}

function callLua(env,L,label,op) {
    const direct = applyDirect(env,op);
    if (direct) return direct.value;
    const call = name => env.resolve(name), top = call('lua_gettop')(L);
    try {
        const {area} = op;
        if (area) {
            const native = call('selection_new')();
            try {
                const [lx,ly,hx,hy] = area;
                const line = call('selection_do_line');
                for (let y=ly; y<=hy; y++) line(lx,y,hx,y,native);
                call('l_selection_push_copy')(L,native);
            } finally { call('selection_free')(native,1); }
        }
        const makingArea = op.library === 'selection';
        call('pushCall')(L,op.library ?? 'des',op.library ? 'area' : op.name,op.args,area && {marker:AREA_ARGUMENT,index:top+1});
        if (call('lua_pcallk')(L,op.args.length,makingArea ? 1 : 0,0,0n,0))
            throw Error(label + ': ' + env.memory.readString(Number(call('lua_tolstring')(L,-1,0))));
        if (makingArea) {
            // Keep the resolved rectangle; the builder's Lua state is closed after generation.
            const ptr = call('l_selection_check')(L,-1);
            const {bounds} = env.views.record('struct selectionvar',env.address(ptr));
            return [bounds.lx,bounds.ly,bounds.hx,bounds.hy];
        }
    } finally { call('lua_settop')(L,top); }
}

function roomView(env,ptr,getTypeName) {
    const room = env.views.record('struct mkroom',ptr);
    return {width:room.hx-room.lx+1, height:room.hy-room.ly+1, region:{x1:room.lx,y1:room.ly,x2:room.hx,y2:room.hy},
        lit:!!room.rlit, irregular:!!room.irregular, needjoining:!!room.needjoining, type:env.memory.readString(getTypeName())};
}

function prepareContents(installed,name,values,label = name) {
    if (!placements.includes(name)) return;
    if (entityMethod(name) && values[0]?.id?.includes(':')) {
        const type = 'mod:' + values[0].id;
        if (!installed.baseKey(name,type)) throw Error(label + ': unknown ' + type);
        values[0] = {...values[0],id:type};
    }
    const field = name === 'monster' ? 'inventory' : 'contents';
    const callback = values[0]?.[field];
    if (typeof callback !== 'function') return;
    values[0] = {...values[0],[field]:true};
    return callback;
}

function placeWithContents(env,L,op,label,onClose) {
    const priorEntity = env.builderEntity, priorClose = env.deferBuilderClose;
    let created, close, room, mergedFrom, mergedInto;
    const priorMerge = env.builderInventoryMerge;
    if (op.name === 'object') env.builderInventoryMerge = (from, into) => { mergedFrom = from; mergedInto = into; };
    env.builderEntity = (kind,ptr) => { if (kind === op.name && ptr) created = ptr; };
    env.deferBuilderClose = (release,ptr,getTypeName) => {
        if (!op.hasContents || (op.name === 'region') !== !!ptr) return false;
        if (ptr) room = roomView(env,ptr,getTypeName);
        close = release;
        return true;
    };
    try { callLua(env,L,label,op); }
    finally {
        env.builderInventoryMerge = priorMerge;
        env.builderEntity = priorEntity;
        env.deferBuilderClose = priorClose;
    }
    if (op.hasContents) onClose(close);
    if (op.name === 'region') return room;
    if (!created) return null;
    return env.builderEntityView(op.name,created === mergedFrom ? mergedInto : created);
}

export function runtimeDes(env,globals,op) {
    if (op.name === 'finishEntity') {
        env.resolve(op.kind === 'monster' ? 'spo_end_moninvent' : 'spo_pop_container')();
        return;
    }
    if (op.name === 'finishRegion') {
        env.invoke('add_doors_to_room', Number(globals.svr.rooms[op.index]));
        return;
    }
    const L = Number(globals.gl.luacore);
    if (!L) throw Error('No runtime Lua state for '+op.name);
    const gx = globals.gx, gy = globals.gy, gc = globals.gc;
    const saved = [Number(gc.coder),gx.xstart,gx.xsize,gy.ystart,gy.ysize];
    return env.transport.scoped(() => {
        const size = env.ctypes.size('struct sp_coder'), coder = env.transport.stackAlloc(size);
        env.services.memset(coder,0,size);
        try {
            [gc.coder,gx.xstart,gx.xsize,gy.ystart,gy.ysize] = [coder,0,COLNO,0,ROWNO];
            if (!entityMethod(op.name) && !op.hasContents)
                return callLua(env,L,op.name,op);
            // This coder expires before a JS callback can finish. Journal a portable
            // close operation so a prompt retry also registers the completed room's doors.
            let close;
            const entity = placeWithContents(env,L,op,op.name,release => {
                if (release) close = op.name === 'region'
                    ? {name:'finishRegion',index:globals.svn.nroom-1} : {name:'finishEntity',kind:op.name};
            });
            return {entity,close};
        } finally {
            [gc.coder,gx.xstart,gx.xsize,gy.ystart,gy.ysize] = saved;
        }
    });
}

function desOperation(name,values) {
    const area = selections.get(values[0]) ?? selections.get(values[0]?.selection);
    return {name,args:values.map(builderArgument), ...(area && {area})};
}

function makeArea(bounds,apply) {
    const handle = {};
    selections.set(handle,apply({name:'selection.area',library:'selection',args:bounds.map(builderArgument)}));
    return handle;
}

export function runtimeMapBuilderApi(apply,env) {
    const des = {};
    for (const name of runtimeNames) {
        des[name] = async (...values) => {
            const callback = prepareContents(env.extensions.installed,name,values);
            const op = desOperation(name,values);
            if (!callback && !entityMethod(name)) return apply(op);
            const {entity,close} = await apply({...op,hasContents:!!callback});
            try {
                if (callback && entity) await callback(entity);
                if (name !== 'region') return entity;
            } finally {
                if (close) await apply(close);
            }
        };
    }
    return {des,area:(...bounds)=>makeArea(bounds,apply)};
}

export function runtimeTrap(env,globals,...args) {
    const call = env.invoke;
    const [spec,x,y] = args;
    const pos = Array.isArray(x) ? x : spec?.coord ?? (spec && typeof spec === 'object' ? [spec.x,spec.y] : [x,y]);
    const trapsBefore = new Map();
    for (let trap = globals.gf.ftrap; trap; trap = trap.ntrap) trapsBefore.set(Number(trap), [trap.ttyp, trap.tseen]);
    runtimeDes(env,globals,desOperation('trap',args));
    // Redraw every new or changed trap, and the requested square.
    for (let trap = globals.gf.ftrap; trap; trap = trap.ntrap) {
        const previous = trapsBefore.get(Number(trap));
        const changed = !previous || trap.ttyp !== previous[0] || trap.tseen !== previous[1];
        if (changed || (trap.tx === pos[0] && trap.ty === pos[1])) call('newsym', trap.tx, trap.ty);
    }
}

export function buildExtensionLevel(env, L, filename, installed, moduleId, level) {
    const globals = env.globals;
    const closeContents = [];
    function apply(op) {
        if (op.name === 'endContents') return closeContents.pop()?.();
        if (op.name === 'rn2') return env.services.rn2(op.bound);
        if (op.name === 'map_description') {
            const { x, y, ...rest } = op.spec;
            const room = globals.gc.coder?.croom;
            setMapDescription(env,{x:x + (room?.lx ?? globals.gx.xstart), y:y + (room?.ly ?? globals.gy.ystart), ...rest});
            return;
        }
        if (!entityMethod(op.name) && !op.hasContents) return callLua(env,L,filename,op);
        return placeWithContents(env,L,op,filename,close => closeContents.push(close));
    }
    async function execute(entry, history) {
        const ops = [];
        history?.begin(entry);
        try {
            await runBuilder(filename, installed, moduleId, level, op => {
                ops.push(op);
                try {
                    const value = apply(op);
                    if (history?.recording) {
                        if (canRecordBuilderOp(op)) history.note(moduleId, 'build', [op], value);
                        else history.discard();
                    }
                    return value;
                } catch (error) { history?.discard(); throw error; }
            });
        } finally { history?.end(entry); }
        // As with gameplay effects, retain private arguments for later replay.
        return {ops:structuredClone(ops),state:installed.exportState()};
    }
    function replay(entry) {
        for (const op of entry.ops) apply(op);
        installed.restoreState(entry.state, {builderReplay:true});
        return true;
    }
    return env.runExtensionBoundary(LEVEL_ENTRY_PREFIX + level.id, execute, replay);
}

function runBuilder(filename, installed, moduleId, level, record) {
    const des = Object.fromEntries(desNames.map(name => [name,(...values) => {
        if (name === 'map_description') {
            const {x, y, ...rest} = values[0];
            return record({name, spec:{x, y, text:rest.text, glyph:rest.glyph, color:rest.color}});
        }
        const callback = prepareContents(installed,name,values,filename);
        if (!callback) return record(desOperation(name,values));
        const entity = record({...desOperation(name,values),hasContents:true});
        return (async () => {
            try {
                if (entity) await callback(entity);
                if (name !== 'region') return entity;
            } finally {
                record({name:'endContents'});
            }
        })();
    }]));
    const api = Object.assign(Object.create(installed.apis.get(moduleId)), {
        des, selection:{area:(...bounds)=>makeArea(bounds,record)},
        rn2:bound=>record({name:'rn2',bound})
    });
    return level.build(api);
}

function canRecordBuilderOp(op) {
    if (op.name === 'rn2') return Number.isSafeInteger(op.bound);
    return !op.spec || Object.values(op.spec)
        .every(value => value == null || typeof value === 'string' || Number.isSafeInteger(value));
}

export async function replayBuilder(installed, entry, playback) {
    const filename = entry.key.slice(LEVEL_ENTRY_PREFIX.length) + '.lua', builder = installed.builders.get(filename);
    if (!builder) playback.unsupported();
    await runBuilder(filename, installed, builder.moduleId, builder.level, op => {
        if (!canRecordBuilderOp(op)) playback.unsupported();
        return playback.consume(builder.moduleId, 'build', JSON.stringify([op]));
    });
    if (installed.serializeState() !== JSON.stringify(entry.value.state)) playback.unsupported();
}
