import { setMapDescription } from './map-descriptions.js';
import { gameGlobals } from './livesnap-state.js';

const desNames = ['door','engraving','exclusion','feature','ladder','level_flags','level_init','levregion',
    'map','map_description','monster','non_diggable','non_passwall','object','region','stair','teleport_region','terrain','trap'];
const selection = Symbol('selection.area');
function luaArgument(value) {
    if (value?.[selection]) return 'selection.area(' + value[selection].map(luaArgument).join(',') + ')';
    if (typeof value === 'string')
        return '"' + value.replace(/["\\\x00-\x1f\x7f]/g, ch => '\\' + String(ch.charCodeAt(0)).padStart(3,'0')) + '"';
    if (value === null || value === undefined) return 'nil';
    if (typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value))) return String(value);
    if (Array.isArray(value)) return '{' + value.map(luaArgument).join(',') + '}';
    if (typeof value !== 'object') throw new TypeError('Unsupported level builder argument: ' + typeof value);
    return '{' + Object.entries(value).map(([key,v]) => '[' + luaArgument(key) + ']=' + luaArgument(v)).join(',') + '}';
}

function executeLua(env,L,source,label) {
    const call = name => env.resolve(name), top = call('lua_gettop')(L);
    try {
        if (call('luaL_loadstring')(L,env.services.literal(source)) || call('lua_pcallk')(L,0,0,0,0n,0))
            throw Error(label + ': ' + env.memory.readString(Number(call('lua_tolstring')(L,-1,0))));
    } finally { call('lua_settop')(L,top); }
}

export function runtimeTrap(env,G,...args) {
    const call = (name,...args) => env.resolve(name)(...args);
    const L = Number(G('gl').luacore);
    if (!L) throw Error('No runtime Lua state for des.trap');
    const gx = G('gx'), gy = G('gy'), gc = G('gc');
    const saved = [Number(gc.coder),gx.xstart,gx.xsize,gy.ystart,gy.ysize];
    const [spec,x,y] = args;
    const pos = Array.isArray(x) ? x : spec?.coord ?? (spec && typeof spec === 'object' ? [spec.x,spec.y] : [x,y]);
    const before = new Map();
    for (let t=G('gf').ftrap; t; t=t.ntrap) before.set(Number(t),[t.ttyp,t.tseen]);
    env.transport.scoped(() => {
        const size = env.ctypes.size('struct sp_coder'), coder = env.transport.stackAlloc(size);
        env.services.memset(coder,0,size);
        try {
            [gc.coder,gx.xstart,gx.xsize,gy.ystart,gy.ysize] = [coder,0,80,0,21];
            executeLua(env,L,'des.trap('+args.map(luaArgument).join(',')+')','des.trap');
        } finally {
            [gc.coder,gx.xstart,gx.xsize,gy.ystart,gy.ysize] = saved;
        }
    });
    for (let t=G('gf').ftrap; t; t=t.ntrap) {
        const previous = before.get(Number(t));
        if (!previous || t.ttyp!==previous[0] || t.tseen!==previous[1] || (t.tx===pos[0] && t.ty===pos[1]))
            call('newsym',t.tx,t.ty);
    }
}

export function buildExtensionLevel(env, L, filename, installed, moduleId, level) {
    const G = gameGlobals(env);
    const closeInventory = [];
    function apply(op) {
        if (op.name === 'endContents') return closeInventory.pop()?.();
        if (op.name === 'rn2') return env.services.rn2(op.bound);
        if (op.name === 'map_description') {
            const { x, y, ...rest } = op.spec;
            setMapDescription(env,{x:x + G('gx').xstart, y:y + G('gy').ystart, ...rest});
            return;
        }
        if (op.name !== 'object' && op.name !== 'monster') return executeLua(env,L,op.source,filename);
        let created, close;
        env.builderEntity = (kind,ptr) => {
            if (kind === op.name && ptr) created = ptr;
        };
        env.deferBuilderClose = release => {
            if (!op.hasContents) return false;
            close = release;
            return true;
        };
        try {
            executeLua(env,L,op.source,filename);
        } finally {
            delete env.builderEntity;
            delete env.deferBuilderClose;
        }
        if (op.hasContents) closeInventory.push(close);
        if (!created) return null;
        const view = env.builderEntityView(op.name, created);
        if (op.type) installed.setEntityType(op.name, view.oid ?? view.mid, op.type);
        return view;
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
        installed.restoreState(entry.state);
        return true;
    }
    return env.runExtensionBoundary('level:' + level.id, execute, replay);
}

function runBuilder(filename, installed, moduleId, level, nativeTypes, record) {
    const args = (op,values) => 'des.' + op + '(' + values.map(luaArgument).join(',') + ')';
    const des = Object.fromEntries(desNames.map(name => [name,(...values) => {
        if (name === 'map_description') {
            const {x, y, ...rest} = values[0];
            return record({name, spec:{x, y, text:rest.text, glyph:rest.glyph, color:rest.color}});
        }
        let type;
        if ((name === 'object' || name === 'monster') && values[0]?.id?.includes(':')) {
            type = 'mod:' + values[0].id;
            const base = installed.baseKey(name,type);
            if (!base) throw Error(filename + ': unknown ' + type);
            values[0] = {...values[0],id:nativeTypes ? type : base};
        }
        const field = name === 'object' ? 'contents' : name === 'monster' ? 'inventory' : undefined;
        const callback = field && values[0]?.[field];
        if (typeof callback !== 'function') return record({name,source:args(name,values),type});
        values[0] = {...values[0],[field]:true};
        const entity = record({name,source:args(name,values),type,hasContents:true});
        return (async () => {
            try {
                if (entity) await callback(entity);
                return entity;
            } finally {
                record({name:'endContents'});
            }
        })();
    }]));
    const api = Object.assign(Object.create(installed.apis.get(moduleId)), {
        des, selection:{area:(...bounds)=>({[selection]:bounds})},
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
    if (JSON.stringify(installed.exportState()) !== JSON.stringify(entry.value.state)) playback.unsupported();
}
