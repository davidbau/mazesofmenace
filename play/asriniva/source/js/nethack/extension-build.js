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

export function buildExtensionLevel(env, L, filename, installed, moduleId, level) {
    const G = gameGlobals(env), call = name => env.resolve(name);
    const literal = env.services.literal, args = (op,values) => 'des.' + op + '(' + values.map(luaArgument).join(',') + ')';
    function executeLua(source) {
        const top = call('lua_gettop')(L);
        try {
            if (call('luaL_loadstring')(L,literal(source)) || call('lua_pcallk')(L,0,0,0,0n,0))
                throw Error(filename + ': ' + env.memory.readString(Number(call('lua_tolstring')(L,-1,0))));
        } finally { call('lua_settop')(L,top); }
    }
    const closeInventory = [];
    function apply(op) {
        if (op.name === 'endContents') return closeInventory.pop()?.();
        if (op.name === 'rn2') return env.services.rn2(op.bound);
        if (op.name === 'map_description') {
            const { x, y, ...rest } = op.spec;
            setMapDescription(env,{x:x + G('gx').xstart, y:y + G('gy').ystart, ...rest});
            return;
        }
        if (op.name !== 'object' && op.name !== 'monster') return executeLua(op.source);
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
            executeLua(op.source);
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
    async function execute() {
        const ops = [];
        function record(op) { ops.push(op); return apply(op); }
        const des = Object.fromEntries(desNames.map(name => [name,(...values) => {
            if (name === 'map_description') return record({name,spec:values[0]});
            let type;
            if ((name === 'object' || name === 'monster') && values[0]?.id?.includes(':')) {
                type = 'mod:' + values[0].id;
                const base = installed.baseKey(name,type);
                if (!base) throw Error(filename + ': unknown ' + type);
                values[0] = {...values[0],id:env.extensionTypes ? type : base};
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
        await level.build(api);
        return {ops,state:installed.exportState()};
    }
    function replay(entry) {
        for (const op of entry.ops) apply(op);
        installed.restoreState(entry.state);
        return true;
    }
    return env.runExtensionBoundary('level:' + level.id, execute, replay);
}
