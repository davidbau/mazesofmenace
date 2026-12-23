import layouts from '../wasm/tu-layouts.json' with {type:'json'};
import { colors } from './livesnap-menu-options.js';

const fields=['primaryCustomGlyphOverrides','rogueCustomGlyphOverrides'];
const compare=(a,b)=>a<b?-1:a>b?1:0;

function replaceSlot(env,slot,value){
    const slots=[...(env.customGlyphPreferences??[null,null])];
    slots[slot]=value;
    env.customGlyphPreferences=slots;
}

function nativeValues(env,slot){
    const lists=env.globals.gs.sym_customizations[slot],rows=new Map();
    for(const [kind,key] of [[2,'codePoint'],[3,'color']]){
        for(let node=lists[kind].details;node;node=node.next){
            const data=node.content, glyph=data.ccolor.glyphidx;
            const rule=rows.get(glyph)??{};
            rule[key]=kind===2?data.urep.u.utf32ch:data.ccolor.nhcolor;
            rows.set(glyph,rule);
        }
    }
    return rows;
}

function withGlyphNames(env,fn){
    const had=env.invoke('glyphid_cache_status');
    if(!had)env.invoke('fill_glyphid_cache');
    try{return fn(env.enableGlyphs(layouts).services.glyphCache);}
    finally{if(!had)env.invoke('free_glyphid_cache');}
}

function savedColor(rgb){
    return rgb&layouts.glyphs.NH_BASIC_COLOR
        ?colors[rgb&15]
        :'#'+rgb.toString(16).padStart(6,'0');
}

// Import only needs to know whether startup changed the base set.
function* changes(env,slot,state){
    if(!state?.name)return;
    for(const [number,values] of nativeValues(env,slot)){
        const base=state.base.get(number), rule={};
        if(values.codePoint && values.codePoint!==base?.codePoint)rule.codePoint=values.codePoint;
        if(values.color && values.color!==base?.color)rule.color=savedColor(values.color);
        if(rule.codePoint || rule.color)yield [number,rule];
    }
}

function apply(env,slot,base,rules){
    if(!rules.length)return;
    const gs=env.globals.gs,previous=gs.symset_which_set;
    gs.symset_which_set=slot;
    try{
        withGlyphNames(env,cache=>{
            // Each validated rule names a distinct glyph. Only the named base
            // can already contain its detail before this batch inserts it.
            cache.restoringBase=base;
            try{
                for(const {glyph,codePoint,color} of rules){
                    const spec='G_'+glyph.slice(2)+(codePoint?':U+'+codePoint.toString(16):'')+(color?'/'+color:'');
                    if(!env.invoke('glyphrep_to_custom_map_entries', env.services.literal(spec),0))
                        throw Error('Invalid custom glyph '+glyph);
                }
            }finally{delete cache.restoringBase;}
        });
    }finally{gs.symset_which_set=previous;}
}

function activate(env,slot,name,base,pending){
    const key=name?.toLowerCase(),rules=pending.get(key)??[];
    if(rules.length){
        pending=new Map(pending);
        pending.delete(key);
    }
    replaceSlot(env,slot,{name,base,pending});
    apply(env,slot,base,rules);
    return !!rules.length;
}

// Capture dat/symbols before player options are parsed. Once a saved inactive
// group is selected, its overrides follow the native set's normal lifetime.
export function loadedGlyphSet(env,slot){
    if(!env.phase2)return;
    const p=env.globals.gs.symset[slot].name;
    if(p)activate(env,slot,env.memory.readString(p),nativeValues(env,slot),
        env.customGlyphPreferences?.[slot]?.pending??new Map());
}

// Inspect the named base without switching either live graphics slot.
function omitGlyphDefaults(env,section,rules,glyphs){
    const byNumber=new Map(rules.map(rule=>[glyphs.get(rule.glyph),{}]));
    const inspect={glyphs:[...byNumber.keys()],match(number,found){
        const base=byNumber.get(number);
        if(!base)return;
        if(found.unicode_val)base.codePoint=env.invoke('unicode_val', found.unicode_val);
        if(found.color)base.color=savedColor(Number(found.color));
    }};
    const glyphsModule=env.enableGlyphs(layouts);
    let utf8=false;
    for(const raw of section.split('\n')){
        const line=raw.trim().replace(/[ \t]+/g,' ').replace(/ #.*$/,'');
        if(/^handling\s*[:=]/i.test(line))utf8=/[:=]\s*UTF8$/i.test(line);
        const key=/^([GS]_\w+)\s*[:=]/.exec(line)?.[1];
        if(!key || (key.startsWith('S_') ? !utf8 : !byNumber.has(glyphs.get(key.toLowerCase()))))continue;
        glyphsModule.call('glyphrep_to_custom_map_entries',env.services.literal(line),0,inspect);
    }
    return rules.filter(rule=>{
        const base=byNumber.get(glyphs.get(rule.glyph));
        if(rule.color===base.color)delete rule.color;
        if(rule.codePoint===base.codePoint)delete rule.codePoint;
        return rule.color!=null || rule.codePoint!=null;
    });
}

function parseSavedGroups(env,rules,name){
    const pending=new Map();
    if(!rules?.length)return pending;
    const file=new TextDecoder().decode(env.filesystem.readFile('/nethack/symbols'));
    const sections=new Map([...file.matchAll(/^\s*(?:start|begin)\s*[:=]\s*([^#\r\n]+)[^\n]*\n([\s\S]*?)^\s*finish\b/gim)]
        .map(match=>[match[1].trim().toLowerCase(),match[2]]));
    return withGlyphNames(env,cache=>{
        const glyphs=new Map(rules.map(rule=>[rule.glyph,-1])),seen=new Set();
        for(const entry of cache.entries)if(entry && glyphs.has(entry.text))glyphs.set(entry.text,entry.glyphnum);
        for(const rule of rules){
            const {symbolSet,glyph,codePoint,color}=rule;
            const key=symbolSet.toLowerCase(),id=key+'\n'+glyph;
            if(!sections.has(key) || seen.has(id) || glyphs.get(glyph)<0 || (codePoint==null && color==null))
                throw Error('Invalid custom glyph override '+symbolSet+'/'+glyph);
            seen.add(id);
            if(!pending.has(key))pending.set(key,[]);
            pending.get(key).push(color==='#000000'?{...rule,color:'black'}:{...rule});
        }
        for(const [key,group] of pending)if(key!==name?.toLowerCase())
            pending.set(key,omitGlyphDefaults(env,sections.get(key),group,glyphs));
        return pending;
    });
}

export function loadSymbolSet(env,slot,name){
    if(!env.invoke('load_symset', env.services.literal(name),slot))throw Error('Unknown symbol set '+name);
}

export function transferCustomGlyphs(env,display,writing){
    const gs=env.globals.gs;
    let changed=false;
    for(const [slot,field] of fields.entries()){
        const state=env.customGlyphPreferences?.[slot],p=gs.symset[slot].name;
        const name=p?env.memory.readString(p):null;
        const current=changes(env,slot,name===state?.name?state:null);
        if(!writing){
            const out=[...(state?.pending?.values()??[])].flat();
            const active=[...current];
            if(active.length)withGlyphNames(env,cache=>{
                for(const [n,rule] of active){
                    const glyph=cache.entries[cache.byGlyph.get(n)]?.text;
                    if(!glyph)throw Error('Custom glyph has no name '+n);
                    out.push({symbolSet:name,glyph,...rule});
                }
            });
            if(out.length)display[field]=out.sort((a,b)=>compare(a.symbolSet,b.symbolSet)||compare(a.glyph,b.glyph));
            continue;
        }
        const pending=parseSavedGroups(env,display[field],name);
        if(!current.next().done){
            // Remove startup overrides, including the Unicode or color half
            // of a combined entry, by asking the native loader for its base.
            replaceSlot(env,slot,{pending});
            loadSymbolSet(env,slot,name);
            changed=true;
        }else if(activate(env,slot,name,state?.base??new Map(),pending))changed=true;
    }
    if(changed)env.invoke('apply_customizations', env.globals.gc.currentgraphics,
        layouts.glyphs.do_custom_colors|layouts.glyphs.do_custom_symbols);
    return changed;
}
