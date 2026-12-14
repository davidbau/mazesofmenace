import { setMapDescription } from './map-descriptions.js';
import { gameGlobals } from './livesnap-state.js';
import { createNativeRecordViews } from './native/record-views.js';

const desNames = ['door','engraving','exclusion','feature','ladder','level_flags','level_init','levregion',
    'map','map_description','monster','non_diggable','non_passwall','object','region','stair','teleport_region','terrain','trap'];
const selections = new WeakMap();
function luaArgument(value) {
    if (selections.has(value)) return '(...)';
    if (typeof value === 'string')
        return '"' + value.replace(/["\\\x00-\x1f\x7f]/g, ch => '\\' + String(ch.charCodeAt(0)).padStart(3,'0')) + '"';
    if (value === null || value === undefined) return 'nil';
    if (typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value))) return String(value);
    if (Array.isArray(value)) return '{' + value.map(luaArgument).join(',') + '}';
    if (typeof value !== 'object') throw new TypeError('Unsupported level builder argument: ' + typeof value);
    return '{' + Object.entries(value).map(([key,v]) => '[' + luaArgument(key) + ']=' + luaArgument(v)).join(',') + '}';
}

function executeLua(env,L,source,label,op) {
    const call = name => env.resolve(name), top = call('lua_gettop')(L);
    try {
        const status = call('luaL_loadstring')(L,env.services.literal(source));
        const area = op?.area;
        if (!status && area) {
            const native = call('selection_new')();
            try {
                const [lx,ly,hx,hy] = area;
                const line = call('selection_do_line');
                for (let y=ly; y<=hy; y++) line(lx,y,hx,y,native);
                call('l_selection_push_copy')(L,native);
            } finally { call('selection_free')(native,1); }
        }
        const makingArea = op?.name === 'selection.area';
        if (status || call('lua_pcallk')(L,area ? 1 : 0,makingArea ? 1 : 0,0,0n,0))
            throw Error(label + ': ' + env.memory.readString(Number(call('lua_tolstring')(L,-1,0))));
        if (makingArea) {
            // Keep the resolved rectangle; the builder's Lua state is closed after generation.
            const ptr = call('l_selection_check')(L,-1);
            const {bounds} = createNativeRecordViews(env).record('struct selectionvar',env.address(ptr));
            return [bounds.lx,bounds.ly,bounds.hx,bounds.hy];
        }
    } finally { call('lua_settop')(L,top); }
}

function roomView(env,ptr,getTypeName) {
    const r = createNativeRecordViews(env).record('struct mkroom',ptr);
    return {width:r.hx-r.lx+1, height:r.hy-r.ly+1, region:{x1:r.lx,y1:r.ly,x2:r.hx,y2:r.hy},
        lit:!!r.rlit, irregular:!!r.irregular, needjoining:!!r.needjoining, type:env.memory.readString(getTypeName())};
}

function entityType(installed,nativeTypes,name,values,label = name) {
    if (!values[0]?.id?.includes(':')) return;
    const type = 'mod:' + values[0].id, base = installed.baseKey(name,type);
    if (!base) throw Error(label + ': unknown ' + type);
    values[0] = {...values[0],id:nativeTypes ? type : base};
    return type;
}

function placeWithContents(env,L,op,label,installed,onClose) {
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
    try { executeLua(env,L,op.source,label); }
    finally { env.builderInventoryMerge = priorMerge; env.builderEntity = priorEntity; env.deferBuilderClose = priorClose; }
    if (op.hasContents) onClose(close);
    if (op.name === 'region') return room;
    if (!created) return null;
    const view = env.builderEntityView(op.name,created === mergedFrom ? mergedInto : created);
    if (op.type) installed.setEntityType(op.name,view.oid ?? view.mid,op.type);
    return view;
}

export function runtimeDes(env,G,op) {
    if (op.name === 'finishEntity') {
        env.resolve(op.kind === 'monster' ? 'spo_end_moninvent' : 'spo_pop_container')();
        return;
    }
    if (op.name === 'finishRegion') {
        env.resolve('add_doors_to_room')(Number(G('svr').rooms[op.index]));
        return;
    }
    const L = Number(G('gl').luacore);
    if (!L) throw Error('No runtime Lua state for '+op.name);
    const gx = G('gx'), gy = G('gy'), gc = G('gc');
    const saved = [Number(gc.coder),gx.xstart,gx.xsize,gy.ystart,gy.ysize];
    return env.transport.scoped(() => {
        const size = env.ctypes.size('struct sp_coder'), coder = env.transport.stackAlloc(size);
        env.services.memset(coder,0,size);
        try {
            [gc.coder,gx.xstart,gx.xsize,gy.ystart,gy.ysize] = [coder,0,80,0,21];
            if (op.name === 'object' || op.name === 'monster') {
                let close = false;
                const entity = placeWithContents(env,L,op,op.name,env.extensions.installed,release => { close = !!release; });
                return {entity,close};
            }
            if (op.hasContents) {
                let created;
                const prior = env.deferBuilderClose;
                env.deferBuilderClose = (_,ptr,getTypeName) => {
                    if (!ptr) return false;
                    created = {index:G('svn').nroom-1, room:roomView(env,ptr,getTypeName)};
                    // The temporary coder ends here. Register doors after JS has placed the contents.
                    return true;
                };
                try { executeLua(env,L,op.source,op.name,op); }
                finally { env.deferBuilderClose = prior; }
                return created;
            }
            return executeLua(env,L,op.source,op.name,op);
        } finally {
            [gc.coder,gx.xstart,gx.xsize,gy.ystart,gy.ysize] = saved;
        }
    });
}

function desOperation(name,values) {
    const area = selections.get(values[0]) ?? selections.get(values[0]?.selection);
    return {name,source:'des.'+name+'('+values.map(luaArgument).join(',')+')', ...(area && {area})};
}

function makeArea(bounds,apply) {
    const handle = {};
    const source = 'return selection.area('+bounds.map(luaArgument).join(',')+')';
    selections.set(handle,apply({name:'selection.area',source}));
    return handle;
}

export function runtimeMapBuilderApi(apply,env) {
    const place = name => async (...values) => {
        const type = entityType(env.extensions.installed,!!env.extensionTypes,name,values);
        const field = name === 'monster' ? 'inventory' : 'contents', callback = values[0]?.[field];
        const hasContents = typeof callback === 'function';
        if (hasContents) values[0] = {...values[0],[field]:true};
        const {entity,close} = await apply({...desOperation(name,values),type,hasContents});
        try {
            if (hasContents && entity) await callback(entity);
            return entity;
        } finally {
            if (close) await apply({name:'finishEntity',kind:name});
        }
    };
    return {
        des:{...Object.fromEntries(['door','engraving','exclusion','feature','ladder','level_flags','level_init','levregion','map','non_diggable','non_passwall','stair','teleport_region','terrain'].map(name=>
            [name,async (...values)=>apply(desOperation(name,values))])),
            object:place('object'), monster:place('monster'),
            async region(...values) {
                const callback = values[0]?.contents;
                if (typeof callback !== 'function') return apply(desOperation('region',values));
                values[0] = {...values[0],contents:true};
                const created = await apply({...desOperation('region',values),hasContents:true});
                if (created) {
                    try { await callback(created.room); }
                    finally { await apply({name:'finishRegion',index:created.index}); }
                }
            }},
        area:(...bounds)=>makeArea(bounds,apply)
    };
}

export function runtimeTrap(env,G,...args) {
    const call = (name,...values) => env.resolve(name)(...values);
    const [spec,x,y] = args;
    const pos = Array.isArray(x) ? x : spec?.coord ?? (spec && typeof spec === 'object' ? [spec.x,spec.y] : [x,y]);
    const before = new Map();
    for (let t=G('gf').ftrap; t; t=t.ntrap) before.set(Number(t),[t.ttyp,t.tseen]);
    runtimeDes(env,G,desOperation('trap',args));
    for (let t=G('gf').ftrap; t; t=t.ntrap) {
        const previous = before.get(Number(t));
        if (!previous || t.ttyp!==previous[0] || t.tseen!==previous[1] || (t.tx===pos[0] && t.ty===pos[1]))
            call('newsym',t.tx,t.ty);
    }
}

export function buildExtensionLevel(env, L, filename, installed, moduleId, level) {
    const G = gameGlobals(env);
    const closeContents = [];
    function apply(op) {
        if (op.name === 'endContents') return closeContents.pop()?.();
        if (op.name === 'rn2') return env.services.rn2(op.bound);
        if (op.name === 'map_description') {
            const { x, y, ...rest } = op.spec;
            const room = G('gc').coder?.croom;
            setMapDescription(env,{x:x + (room?.lx ?? G('gx').xstart), y:y + (room?.ly ?? G('gy').ystart), ...rest});
            return;
        }
        if (op.name !== 'object' && op.name !== 'monster' && !op.hasContents) return executeLua(env,L,op.source,filename,op);
        return placeWithContents(env,L,op,filename,installed,close => closeContents.push(close));
    }
    async function execute(entry, history) {
        const ops = [], nativeTypes = !!env.extensionTypes;
        history?.begin(entry, nativeTypes);
        try {
            await runBuilder(filename, installed, moduleId, level, nativeTypes, op => {
                ops.push(op);
                try {
                    const value = apply(op);
                    if (history?.recording) {
                        if (canRecordBuilderOp(op)) history.host(moduleId, 'build', [op], value);
                        else history.discard();
                    }
                    return value;
                } catch (error) { history?.discard(); throw error; }
            });
        } finally { history?.end(entry); }
        return {ops,state:installed.exportState()};
    }
    function replay(entry) {
        for (const op of entry.ops) apply(op);
        installed.restoreState(entry.state, {builderReplay:true});
        return true;
    }
    return env.runExtensionBoundary('level:' + level.id, execute, replay);
}

function runBuilder(filename, installed, moduleId, level, nativeTypes, record) {
    const des = Object.fromEntries(desNames.map(name => [name,(...values) => {
        if (name === 'map_description') {
            const {x, y, ...rest} = values[0];
            return record({name, spec:{x, y, text:rest.text, glyph:rest.glyph, color:rest.color}});
        }
        const type = (name === 'object' || name === 'monster') ? entityType(installed,nativeTypes,name,values,filename) : undefined;
        const field = name === 'object' || name === 'region' ? 'contents' : name === 'monster' ? 'inventory' : undefined;
        const callback = field && values[0]?.[field];
        if (typeof callback !== 'function') return record({...desOperation(name,values),type});
        values[0] = {...values[0],[field]:true};
        const entity = record({...desOperation(name,values),type,hasContents:true});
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
    return !op.spec || Object.values(op.spec).every(v => v == null || typeof v === 'string' || Number.isSafeInteger(v));
}

export async function replayBuilder(installed, entry, playback) {
    const filename = entry.key.slice(6) + '.lua', builder = installed.builders.get(filename);
    if (!builder) playback.unsupported();
    await runBuilder(filename, installed, builder.moduleId, builder.level, entry.callback.payload, op => {
        if (!canRecordBuilderOp(op)) playback.unsupported();
        return playback.consume(builder.moduleId, 'build', JSON.stringify([op]));
    });
    if (installed.serializeState() !== JSON.stringify(entry.value.state)) playback.unsupported();
}
