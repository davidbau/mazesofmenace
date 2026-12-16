import { patternSpellings, savePattern } from './livesnap-menu-options.js';
import cmdAbi from './command-abi.json' with {type:'json'};
import { createNativeRecordViews } from './native/record-views.js';
import { decodeNativeText, encodeNativeText, enumKey, enumIndex, enums, gameGlobals } from './livesnap-state.js';

// Option names from optlist.h and their fields in struct instance_flags.
export const wizardOptionsExtension = 'org.nethack.wizard-options';
export const bindingOrderExtension = 'org.nethack.binding-order';
export const coveredBindingsExtension = 'org.nethack.covered-bindings';
export const rulePatternExtensions={autopickupExceptions:'org.nethack.pickup-pattern-bytes',messageRules:'org.nethack.message-pattern-bytes'};
export const configOptionsExtension = 'org.nethack.config-options';
export const crashOptionsExtension = 'org.nethack.crash-options';
export const bindingBytesExtension='org.nethack.binding-bytes';
export const soundOptionExtension='org.nethack.sound-option';
export const ttyOptionsExtension = 'org.nethack.tty-options';
export const mapOptionsExtension = 'org.nethack.map-options';
const disclosures=['inventory','attributes','vanquished','genocided','conduct','overview'];
const policyKeys='ny?+-#', policies=['prompt no','prompt yes','prompt choose order','always','never','always choose order'];
function transferDisclosure(bytes,policy,writing) {
    disclosures.forEach((key,n)=>{
        const i=writing ? policies.indexOf(policy[key]) : policyKeys.indexOf(String.fromCharCode(bytes[n]));
        if(i<0 || (policies[i].endsWith(' order') && key!=='vanquished' && key!=='genocided'))
            throw Error('Invalid Livesnap disclosure policy');
        if(writing)bytes[n]=policyKeys.charCodeAt(i);
        else policy[key]=policies[i];
    });
}
export const keypadDirections=[49,50,51,52,54,55,56,57];
function restoredLayoutOrder(keys,layout,spaceBound,viReset) {
    // Explicit number_pad:0 also resets vi. Each reset toggles the empty Space slot.
    const space=keys.indexOf(32);
    if(space>0 || (!spaceBound && space!==(viReset || layout && layout!=='vi'?0:-1)))return true;
    if(layouts.includes(layout)){
        // After reset_commands releases the vi directions, these keypad defaults normally appear as j, ^N, N, ^L, l, u, k, h.
        const positions=[106,14,78,12,108,117,107,104].map(key=>keys.indexOf(key)).filter(i=>i>=0);
        if(positions.some((position,i)=>i>0 && position<positions[i-1]))return true;
    }
    // Leaving swapped vi reinserts Ctrl-Z before z. A fresh command table has z first.
    return layout!=='vi with y-z swap' && keys.includes(26) && keys.indexOf(26)<keys.indexOf(122);
}
const northwestKeys=[25,89,121], zKeys=[26,90,122];
const metaYZ=key=>key>127 && [25,26,89,90,121,122].includes(key&127);
// Retain empty nodes that can be reused by a later rebind or layout swap.
const emptyDirection=(i,byte)=>(i.num_pad ? viDirections.includes(byte) : keypadDirections.includes(byte&127))
    || (i.num_pad || (i.num_pad_mode&1)) && northwestKeys.includes(byte)
    || (i.num_pad || !(i.num_pad_mode&1)) && zKeys.includes(byte);
export const viDirections=[...'bhjklnu'].flatMap(ch=>[ch.charCodeAt(0),ch.toUpperCase().charCodeAt(0),ch.charCodeAt(0)&31]);
export const directionBinding=byte=>byte===176 || viDirections.includes(byte) || keypadDirections.includes(byte&127) || byte<128 && !!pairedLayoutKey(byte);
// PC keypad mode replaces Meta-0. Vi directions can hide aliases and empty slots.
// Keep edits that the visible binding and keypad default cannot reconstruct.
function keypadHistory(env,byte,layout,command,original){
    // Space and the unswapped keypad directions have no partner to carry their history.
    if(original && [32,52,54].includes(byte))return true;
    if(byte===176)return ['vi','keypad','pc meta-0'].includes(layout);
    if(layout==='vi' && keypadDirections.includes(byte-128) && original)return true;
    if(!viDirections.includes(byte))return false;
    const stock=env.alternateCommandBindings?.get(byte)??0;
    return layout==='vi' || layout==='keypad' && (original!==stock || command===stock);
}
const movedDirection=byte=>directionBinding(byte) && (byte>127 || !pairedLayoutKey(byte));
const clearedMetaDigit=(env,byte,layout)=>layout!=='vi' && keypadDirections.includes(byte-128) && !env.alternateCommandBindings?.has(byte);
const releasedMetaDigits=state=>state?.backups?.some(row=>row.byte!==178 && keypadDirections.includes(row.byte-128) && row.command==='nothing');
const layouts=['numeric keypad','numeric keypad with pc compatibility','phone keypad','phone keypad with pc compatibility'];
const invertModes=['toggle every row','skip protected rows when selecting','never toggle protected rows'];
const crashTextOptions = ['crash_email','crash_name'];

export function readCrashOptions(env) {
    const gc=gameGlobals(env)('gc'), state={crash_urlmax:gc.crash_urlmax};
    for (const key of crashTextOptions) state[key]=gc[key] ? env.memory.readString(Number(gc[key])) : null;
    return state;
}

export function writeCrashOptions(env, state) {
    const gc=gameGlobals(env)('gc');
    for (const key of crashTextOptions) {
        if (!Object.hasOwn(state,key)) continue;
        if (gc[key]) env.memory.free(Number(gc[key]));
        gc[key]=state[key]===null ? 0 : env.memory.cstring(state[key]);
    }
    if (Object.hasOwn(state,'crash_urlmax')) gc.crash_urlmax=state.crash_urlmax;
}

// Recall is oldest first. A pending confirmation can outlive the repeat command.
export function menuToggles(env,{commandContext,history}) {
    const entries=[...(history.messages ?? []), history.pendingMessage];
    const repeat=commandContext.repeatCommand;
    // A bare #toggle fails. Visible confirmations below already identify the option.
    const toggle=repeat?.[0]?.command==='toggle' && !/Use #optionsfull to set any option instead| option toggled /.test(history.pendingMessage?.text);
    let toggles = env.menuChanges?.(entries,history.oldestAtNextWrite,toggle), messages = env.configuredOptionMessages, parsed=!!toggles?.scores, ambiguous, scoreAccepted;
    // Even an invalid score list clears the old values before parsing.
    if (parsed) {
        const f=gameGlobals(env)('flags','struct flag');
        if (!f.end_top && !f.end_around && !f.end_own) delete toggles.scores;
    }
    const display={};
    for (const [index,entry] of entries.entries()) {
        if (!entry) continue;
        // getlin echoes have no move. Do not treat typed text as a confirmation.
        if (entry.move==null) {
            // Esc and empty input echo the same prompt. Both close the menu.
            const input=/^Set (scores|statushilites|pile_limit|suppress_alert) to what\? (.*)$/.exec(entry.text);
            if (input) {
                toggles ??= {};
                const [,name,answer]=input, next=entries[index+1]?.text;
                // A rejected value still ran parseoptions and ended file mode.
                const missing=next==="Missing parameter for '"+name+":'.";
                if (answer || missing) parsed=true;
                else if (name!=='scores') ambiguous=name;
                if (name==='scores') {
                    if (answer.trim()) scoreAccepted ||= !/^(Unknown scores parameter |Values for scores:)/.test(next);
                } else if (answer || missing
                    || (name==='statushilites' && env.statusDurationReset())) toggles[name]=true;
            }
            if (/^What new (autopickup exception|menucolor|message) pattern\?/.test(entry.text)) toggles ??= {};
            continue;
        }
        if (entry.text.trimEnd()==='Bind which key?' || entry.text.startsWith('Added hilite ')) toggles ??= {};
        if (!/ option toggled |idlecheckpoint|sortvanquished|perminv_mode/.test(entry.text)) continue;
        for (const text of entry.text.split('  ')) {
            if (text==="There is no underlying support for 'idlecheckpoint' compiled in.") {
                (toggles ??= {}).idlecheckpoint=false;
                messages=false;
            }
            if (/^'sortvanquished' (changed to|not changed, still) ".: .+"\.$/.test(text))
                (toggles ??= {}).sortvanquished=true;
            if (/^'perminv_mode' (changed to|is still) '[^']+' \(.+\)\.$/.test(text))
                (toggles ??= {}).perminv_mode=true;
            const match=/^'([a-zA-Z_]+)' option toggled (on|off)\.$/.exec(text);
            if (match) {
                (toggles ??= {})[match[1]]=match[2]==='on';
                const enabled=toggles[match[1]];
                if (match[1]==='guicolor') display.guiColor=enabled;
                if (match[1]==='wraptext') display.wrapText=enabled;
                if (match[1]==='ascii_map' || match[1]==='tiled_map') {
                    display.asciiMap=match[1]==='ascii_map' ? enabled : !enabled;
                    display.tiledMap=!display.asciiMap;
                }
                messages=true;
            }
        }
    }
    if (scoreAccepted) toggles.scores=true;
    else if (scoreAccepted===false) delete toggles.scores;
    // Closing the compact menu restores give_opt_msg. A menu prefix opens the full menu instead.
    if (repeat?.length===1 && repeat[0].command==='options') messages=true;
    // Closing a menu clears redraw requests even if no option changed.
    if (!toggles && repeat?.some(({command})=>command==='options'||command==='optionsfull')) toggles={};
    return {toggles,messages,parsed,ambiguous,display};
}

export function readMapOptionState(env) {
    const G=gameGlobals(env), options=G('go'), flags=G('iflags','struct instance_flags');
    return {backgroundColors:Boolean(flags.bgcolors), guiColor:Boolean(flags.wc2_guicolor), wrapText:Boolean(flags.wc2_wraptext),
        asciiMap:Boolean(flags.wc_ascii_map), tiledMap:Boolean(flags.wc_tiled_map),
        pendingRedraw:Boolean(options.opt_need_redraw), pendingGlyphReset:Boolean(options.opt_need_glyph_reset)};
}
export const wizardOptionFields = {
    debug_hunger:'debug_hunger', debug_mongen:'debug_mongen', debug_overwrite_stairs:'debug_overwrite_stairs',
    menu_tab_sep:'menu_tab_sep', monpolycontrol:'mon_polycontrol', montelecontrol:'mon_telecontrol',
    sanity_check:'sanity_check', travel_debug:'trav_debug', wizmgender:'wizmgender', wizweight:'wizweight'
};

export function readWizardOptions(env) {
    const flags = gameGlobals(env)('iflags','struct instance_flags');
    return Object.fromEntries(Object.entries(wizardOptionFields).map(([name,field]) => [name,Boolean(flags[field])]));
}

function booleans(record, output, writing, mapping) {
    for (const [key,field] of Object.entries(mapping)) {
        if (!(field in record)) throw Error('Missing option '+field);
        if (writing) record[field]=Number(!!output[key]);
        else if (record[field]) output[key]=true;
    }
}

export function optionLines(env,counter,writer) {
    if(!env.resolve(counter)())return [];
    return env.transport.scoped(()=>{
        const at=env.transport.stackAlloc(env.ctypes.size('struct strbuf'));
        env.resolve('strbuf_init')(at);
        try {
            env.resolve(writer)(at);
            const str=env.ctypes.getField('struct strbuf',at,'str','char *');
            // Status titles can contain newlines. The parser lowercases selectors, keeping directive names distinct.
            return str?env.memory.readString(Number(str)).trimEnd().split(/\n(?=OPTIONS=|AUTOCOMPLETE=)/):[];
        } finally {env.resolve('strbuf_empty')(at);}
    });
}

export function boundCommand(env, byte) {
    const fields = cmdAbi.records.Cmd_bind.fields, view = env.memory.view;
    const pointer = at => Number(view.getBigUint64(at, true));
    for (let at = Number(gameGlobals(env)('gc').Cmd.cmdbinds); at; at = pointer(at + fields.next.offset)) {
        if (view.getUint8(at + fields.key.offset) !== byte) continue;
        const command = pointer(at + fields.cmd.offset);
        if (command) return env.memory.readString(pointer(command + cmdAbi.records.ext_func_tab.fields.ef_txt.offset));
        return null;
    }
}

// Native reset_commands keeps the commands hidden by movement keys until the layout changes.
export function undoKeyBindings(env, saved) {
    const base = env.requireGlobal('extcmdlist'), space = env.requireGlobal('cmd.update_rest_on_space.restonspace');
    const directionSlots = () => new BigUint64Array(env.memory.buffer, env.requireGlobal('cmd.reset_commands.back_dir_cmd'), 24);
    const underSpace = env.requireGlobal('cmd.update_rest_on_space.unrestonspace');
    const cmd = gameGlobals(env)('gc').Cmd;
    const fields = cmdAbi.records.Cmd_bind.fields, nodes = new Map();
    let view = env.memory.view;
    for (let p = Number(cmd.cmdbinds); p; p = Number(view.getBigUint64(p + fields.next.offset, true)))
        nodes.set(view.getUint8(p + fields.key.offset), p);
    const isEmpty = p => {
        if (view.getBigUint64(p + fields.cmd.offset, true)) return false;
        if (view.getUint8(p + fields.userbind.offset) || view.getBigUint64(p + fields.param.offset, true))
            throw Error('Unexpected empty command binding');
        return true;
    };
    if (!saved) return {base, space, initiator: cmd.extcmd_char, directions: directionSlots().slice(),
        order: Uint16Array.from(nodes, ([key,p]) => key + (isEmpty(p) ? 256 : 0) + (view.getUint8(p + fields.userbind.offset) ? 512 : 0)),
        underSpace: Number(env.memory.view.getBigUint64(underSpace, true)), changes: [...(env.commandBindingChanges ?? [])]};
    // cmd_from_func selects the first printable alias. Layout changes can also leave empty nodes.
    let next = 0;
    for (let i = saved.order.length - 1; i >= 0; --i) {
        const entry = saved.order[i], key = entry & 255, empty = !!(entry & 256);
        let p = nodes.get(key);
        if (p ? isEmpty(p) !== empty : !empty) throw Error('Replay checkpoint changed command binding');
        if (!p) {
            p = env.memory.calloc(1, cmdAbi.records.Cmd_bind.size);
            if (!p) throw Error('Unable to restore empty command binding');
            view = env.memory.view;
            view.setUint8(p + fields.key.offset, key);
        }
        nodes.delete(key);
        view.setUint8(p + fields.userbind.offset, Number(!!(entry & 512)));
        view.setBigUint64(p + fields.next.offset, BigInt(next), true);
        next = p;
    }
    for (const p of nodes.values()) {
        if (!isEmpty(p)) throw Error('Replay checkpoint added command binding');
        env.memory.free(p);
    }
    cmd.cmdbinds = next;
    cmd.extcmd_char = saved.initiator;
    const relocate = p => !p ? 0 : p === saved.space ? space : base + (p - saved.base);
    directionSlots().set(saved.directions.map(p => BigInt(relocate(Number(p)))));
    env.memory.view.setBigUint64(underSpace, BigInt(relocate(saved.underSpace)), true);
    env.commandBindingChanges = new Map(saved.changes.map(([key, change]) =>
        [key, {...change, original: relocate(change.original), command: relocate(change.command)}]));
}

// Without layouts, return the partner for any supported key swap.
function pairedLayoutKey(byte, before, after) {
    const ascii=byte & 127;
    if (before===undefined || (before==='vi swapped y/z')!==(after==='vi swapped y/z')) {
        if (northwestKeys.includes(ascii)) return byte+1;
        if (zKeys.includes(ascii)) return byte-1;
    }
    if (before!==undefined && (before==='phone digit')===(after==='phone digit')) return 0;
    if(ascii>=49 && ascii<=51)return byte+6;
    if(ascii>=55 && ascii<=57)return byte-6;
    return 0;
}

// Keypad run and rush share a byte. On release, the first backup determines
// whether the second empty backup removes a node or inserts an empty one.
function coveredSlot(env, byte, allowShared=false) {
    if (byte === 32) return env.requireGlobal('cmd.update_rest_on_space.unrestonspace');
    const start = env.requireGlobal('cmd.reset_commands.back_dir_key');
    const keys = env.memory.HEAPU8.subarray(start,start+24), slot = keys.indexOf(byte);
    return slot < 0 || !allowShared && keys.lastIndexOf(byte)!==slot ? 0 : env.requireGlobal('cmd.reset_commands.back_dir_cmd') + 8 * slot;
}

export function readOptions(env, extensions, toggles) {
    const G=gameGlobals(env), f=G('flags','struct flag'), i=G('iflags','struct instance_flags');
    if(extensions && env.configuredSounds!==undefined && Boolean(i.sounds)!==(toggles?.sounds ?? env.configuredSounds))
        extensions[soundOptionExtension]={enabled:Boolean(i.sounds)};
    const text=a=>env.memory.readString(a.address);
    const classes=a=>Array.from(text(a),c=>enumKey('objectClass',c.charCodeAt(0)));
    const order=(group,index)=>enums[group][index].key;
    const out={paranoidConfirmations:String(f.paranoia_bits),versionComponents:String(f.versinfo),
        autoUnlockActions:String(f.autounlock),pileLimit:f.pile_limit,scoreListTop:f.end_top,scoreListAround:f.end_around,
        messageHistoryLimit:i.msg_history,pickupBurden:enumKey('burden',f.pickup_burden),vanquishedSort:order('vanquishedSort',f.vanq_sortmode),
        selectedPantheon:enumKey('pantheon',f.pantheon),suppressAlertsBefore:f.suppress_alert?
            [24n,16n,8n].map(n=>String(f.suppress_alert>>n&255n)).join('.'):'',
        discoverySort:order('discoverySort','osca'.indexOf(String.fromCharCode(f.discosort))),
        lootSort:order('lootSort','nlf'.indexOf(String.fromCharCode(f.sortloot))),inventoryClassOrder:classes(f.inv_order),
        menuStyle:enumKey('menuStyle',f.menu_style),lootLetterStyle:order('lootLetterStyle',Number(!!f.lootabc)),
        runDisplayMode:enumKey('runDisplayMode',f.runmode),disclosurePolicy:{}};
    transferDisclosure(f.end_disclose,out.disclosurePolicy,false);
    optionBits(G,f,i,out,false);
    if(i.num_pad)out.directionKeyLayout=layouts[i.num_pad_mode&3];
    else if(i.num_pad_mode&1)out.directionKeyLayout='vi with y-z swap';
    if(i.menuinvertmode!==1)out.menuInvertBehavior=invertModes[i.menuinvertmode];
    if(i.prevmsg_window!==115)out.previousMessageDisplay={99:'combination',102:'full history',114:'reversed history'}[i.prevmsg_window];
    if(!f.nopick_dropped)out.pickupDropped=true;
    if(!i.status_updates)out.statusUpdates=false;
    if(i.altmeta)out.combineMetaEscape=true;
    if(f.pickup_types[0])out.pickupClasses=classes(f.pickup_types);
    function addRule(field,rule,action){
        const rows=out[field]??=[];
        const pattern=savePattern(env.memory.readString(rule.pattern),extensions,rulePatternExtensions[field],rows.length);
        rows.push({pattern,action});
    }
    for(let rule=G('ga').apelist;rule;rule=rule.next)
        addRule('autopickupExceptions',rule,rule.grab?'always pick up':'never pick up');
    for(let rule=G('gp').plinemsg_types;rule;rule=rule.next)
        addRule('messageRules',rule,messageActions[Math.abs(rule.msgtype)]);
    const addBinding=(key,bytes)=>{
        const rows=out.commandBindings??=[];
        rows.push({key,command:savePattern(bytes,extensions,bindingBytesExtension,rows.length)});
    };
    if(env.alternateCommandBindings?.size || env.commandBindingChanges?.size || env.resolve('count_bind_keys')())env.transport.scoped(()=>{
        const buf=env.transport.stackAlloc(128), fields=cmdAbi.records.Cmd_bind.fields;
        const commandFields=cmdAbi.records.ext_func_tab.fields, view=env.memory.view;
        const pointer=at=>Number(view.getBigUint64(at,true));
        const nameOf=cmd=>cmd ? env.memory.readString(pointer(cmd+commandFields.ef_txt.offset)) : 'nothing';
        const keyOf=byte=>env.memory.readString(Number(env.resolve('key2txt')(byte,buf)));
        const active=new Map(), keys=[], present=new Uint8Array(256);
        for(let at=Number(G('gc').Cmd.cmdbinds);at;at=pointer(at+fields.next.offset)){
            const byte=view.getUint8(at+fields.key.offset), command=pointer(at+fields.cmd.offset);
            present[byte]=1;
            // Match get_changed_key_binds without splitting a parameter at embedded newlines.
            if(command && view.getUint8(at+fields.userbind.offset) && view.getUint8(command+commandFields.key.offset)!==byte){
                const param=pointer(at+fields.param.offset);
                addBinding(keyOf(byte),nameOf(command)+(view.getUint32(command+commandFields.flags.offset,true)&16384
                    ? '('+(param ? env.memory.readString(param) : '(null)')+')' : ''));
            }
            if(!command){
                // Rebinding an empty Space slot keeps its position in the changed-key menu.
                if(byte===32){keys.push(byte);continue;}
                // A later Y/Z or phone layout swap requires both nodes, even when one command is empty.
                if(!extensions || !emptyDirection(i,byte))continue;
                const state=extensions[coveredBindingsExtension]??={};
                (state.backups??=[]).push({byte,command:'nothing'});
            }
            keys.push(byte);
            if(byte<128 || command)active.set(byte,at);
        }
        for(let at=env.requireGlobal('extcmdlist');pointer(at+commandFields.ef_txt.offset);at+=cmdAbi.records.ext_func_tab.size){
            const byte=view.getUint8(at+commandFields.key.offset);
            if(byte && !present[byte])addBinding(keyOf(byte),'nothing');
        }
        const tracked=new Map(env.commandBindingChanges);
        // Space already has its live binding and rest_on_space backup. Only explicit removal needs tracking.
        if(tracked.get(32)?.command)tracked.delete(32);
        const remember=(kind,byte,command,change,swapped=false)=>{
            const state=extensions[coveredBindingsExtension]??={};
            (state[kind]??=[]).push({byte,command,...change.original!==undefined&&{original:nameOf(change.original),layout:change.layout},
                ...swapped&&{swapped},...kind==='assignments' && change.moved && directionBinding(byte) && {moved:true}});
        };
        const coveredKeys=new Set();
        if(extensions)for(const [byte,change] of [...tracked].sort(([a],[b])=>a-b)){
            let coveredByte=byte, slot=coveredSlot(env,byte);
            const paired=pairedLayoutKey(byte,change.layout,env.commandBindingLayout(byte));
            // reset_commands swaps existing pairs before taking the backup.
            if(paired && (!slot || pointer(slot)!==change.command)){
                if(tracked.get(paired)?.command===change.command)continue;
                coveredByte=paired;
                slot=coveredSlot(env,paired);
            }
            const at=active.get(coveredByte);
            // A swapped direction can hide the explicit removal of its original command.
            if(slot && pointer(slot)===change.command && at
                && (change.command || byte===32 || env.alternateCommandBindings?.has(coveredByte)
                    || (i.num_pad && change.original && keypadDirections.includes(byte))
                    || (!i.num_pad && change.original && (paired || viDirections.includes(byte) && change.layout==='keypad'
                        && pointer(at+fields.cmd.offset)!==change.original)))
                && (pointer(at+fields.cmd.offset)!==change.command || change.layout!==env.commandBindingLayout(byte))
                && (byte!==32 || f.rest_on_space)){
                coveredKeys.add(coveredByte);
                remember('covered',byte,nameOf(change.command),change,coveredByte!==byte);
            }
        }
        // Rebinding a movement key changes its visible command, leaving its backup intact.
        const nonDefault=(byte,cmd)=>{
            const alternate=env.alternateCommandBindings?.get(byte);
            return alternate ? cmd!==alternate : cmd && view.getUint8(cmd+commandFields.key.offset)!==byte;
        };
        if(extensions)for(const byte of [32,...(i.num_pad ? [...keypadDirections,...keypadDirections.map(b=>b+128)] : viDirections)]){
            const backup=pointer(coveredSlot(env,byte,true));
            if(nonDefault(byte,backup) && !coveredKeys.has(byte)){
                const state=extensions[coveredBindingsExtension]??={};
                (state.backups??=[]).push({byte,command:nameOf(backup)});
            }
        }
        // The conditional Y/Z swap can also move a stock command beneath a movement key.
        if(extensions && !i.num_pad)for(const normal of northwestKeys){
            const swap=!!(i.num_pad_mode&1), byte=normal+Number(swap), cmd=pointer(coveredSlot(env,byte));
            if(swap ? cmd && view.getUint8(cmd+commandFields.key.offset)===byte : !cmd)continue;
            if(coveredKeys.has(byte))continue;
            const state=extensions[coveredBindingsExtension]??={};
            (state.backups??=[]).push({byte,command:nameOf(cmd)});
        }
        extensions?.[coveredBindingsExtension]?.backups?.sort((a,b)=>a.byte-b.byte);
        for(const byte of [32,...(i.num_pad ? viDirections : keypadDirections)]){
            const at=active.get(byte), cmd=at && pointer(at+fields.cmd.offset);
            if(cmd && nonDefault(byte,cmd) && !view.getUint8(at+fields.userbind.offset)
                && (tracked.get(byte)?.command!==cmd || tracked.get(byte)?.original===cmd))
                tracked.set(byte,{command:cmd});
        }
        // The live Y/Z command can differ from its last assignment after a layout swap.
        for(const byte of [...northwestKeys,...zKeys])if(emptyDirection(i,byte)){
            const at=active.get(byte), command=at && pointer(at+fields.cmd.offset);
            if(command && view.getUint8(command+commandFields.key.offset)!==byte)tracked.set(byte,{command});
        }
        for(const [byte] of env.alternateCommandBindings??[])
            if(!active.has(byte))tracked.set(byte,{});
        for(const [byte,change] of [...tracked].sort(([a],[b])=>a-b)){
            const at=active.get(byte), cmd=at && pointer(at+fields.cmd.offset);
            let command='nothing';
            if(cmd){
                const explicit=view.getUint8(at+fields.userbind.offset);
                // Leaving QWERTZ can put the explicit stock Z binding back on its own key.
                // Its user flag and list position are already retained in bindingOrder.
                if(explicit && env.commandBindingLayout(byte)==='vi'
                    && zKeys.includes(byte) && view.getUint8(cmd+commandFields.key.offset)===byte)continue;
                // Restoring a covered key clears its native userbind flag.
                const releasedKeypad=!explicit && change.moved && cmd!==env.alternateCommandBindings?.get(byte)
                    && (i.num_pad && viDirections.includes(byte) && change.layout==='keypad'
                        || !i.num_pad && keypadDirections.includes(byte) && change.layout==='vi');
                if(cmd===change.original && !releasedKeypad || (explicit ? view.getUint8(cmd+commandFields.key.offset)!==byte
                    : cmd!==change.command || coveredKeys.has(byte)))continue;
                command=env.memory.readString(pointer(cmd+commandFields.ef_txt.offset));
                const param=pointer(at+fields.param.offset);
                const missingParam=!param && (view.getUint32(cmd+commandFields.flags.offset,true)&16384);
                // C's binding menu suppresses released assignments once their user flag is clear.
                if(extensions && (missingParam || !explicit))
                    remember('released',byte,command,change);
                if(missingParam){
                    if(!extensions)throw Error('Unrepresentable command binding: '+command+' has lost its parameter');
                    continue;
                }
                if(param)command+='('+env.memory.readString(param)+')';
            // An unbinding only matters when the new layout has a default for this byte.
            } else if(!zKeys.includes(byte) && !env.alternateCommandBindings?.has(byte) && !(byte===32 && f.rest_on_space)
                && !(i.num_pad ? keypadDirections.includes(byte&127) || (byte===176 && (i.num_pad_mode&1))
                    : viDirections.includes(byte) || !(i.num_pad_mode&1) && northwestKeys.includes(byte)))continue;
            const key=keyOf(byte);
            if(!out.commandBindings?.some(binding=>binding.key===key))
                addBinding(key,command);
        }
        // Rebinding the visible key on import can attribute a swapped assignment to its partner.
        if(extensions){
            const edits=env.commandBindingChanges??new Map();
            const affected=new Set(), changes=[...edits].sort(([a],[b])=>a-b);
            for(const [byte,change] of changes){
                const paired=pairedLayoutKey(byte,change.layout,env.commandBindingLayout(byte)), state=extensions[coveredBindingsExtension];
                // Layout changes can cover both the original command and its position in the binding list.
                // Meta-2 has a stock two-weapon binding. Releasing keypad movement can silently remove it.
                if(byte===178){
                    const at=active.get(byte), live=at ? pointer(at+fields.cmd.offset) : 0;
                    if(change.layout!==env.commandBindingLayout(byte) || live!==change.command || (!live && releasedMetaDigits(state))){
                        affected.add(byte);continue;
                    }
                }
                if(keypadHistory(env,byte,change.layout,change.command,change.original)
                    || (change.moved && movedDirection(byte))
                    || (!change.command && change.original && clearedMetaDigit(env,byte,change.layout)
                        && (active.has(byte) || env.commandBindingLayout(byte)!==change.layout))){affected.add(byte);continue;}
                // Meta Y/Z has no movement backup or stock command. Its visible bindings and order suffice.
                const partner=pairedLayoutKey(byte);
                if(partner && byte<128){
                    affected.add(byte);affected.add(partner);continue;
                }
                if(!paired || metaYZ(byte) || !change.command || state?.covered?.some(r=>r.byte===byte) || state?.released?.some(r=>r.byte===byte && r.original!==undefined))continue;
                const other=edits.get(paired);
                if([byte,paired].some(key=>{
                    // A fresh assignment on the other Meta-digit can use the same command.
                    if(key===paired && other?.command===change.command && other.layout===env.commandBindingLayout(key))return false;
                    const at=active.get(key);
                    return at && view.getUint8(at+fields.userbind.offset) && pointer(at+fields.cmd.offset)===change.command
                        && view.getUint8(change.command+commandFields.key.offset)!==key;
                })){affected.add(byte);affected.add(paired);}
            }
            for(const [byte,change] of changes)if(affected.has(byte))remember('assignments',byte,nameOf(change.command),change);
        }
        if(extensions){
            const stock=[], moved=[], missing=[];
            let passedExisting=keys[0]===32 && !active.has(32), needsOrder=false;
            for(const [key,at] of active){
                const change=tracked.get(key);
                const assigned=view.getUint8(at+fields.userbind.offset) && pointer(at+fields.cmd.offset);
                // The tty prints a null parameter and the literal text "(null)" identically.
                if(assigned && (view.getUint32(assigned+commandFields.flags.offset,true)&16384) && !pointer(at+fields.param.offset))
                    missing.push(key);
                // Space already retains its list position through the option backup or assignment.
                if(assigned && change?.moved && key!==32 && !metaYZ(key))moved.push(key);
                // Import prepends aliases on unused keys. A layout switch can put movement keys ahead of them.
                if(assigned && ((change && !change.original && change.command===assigned)
                    || metaYZ(key)
                    || ((i.num_pad || (i.num_pad_mode&1)) && northwestKeys.includes(key))))needsOrder ||= passedExisting;
                else passedExisting=true;
                if(assigned && view.getUint8(assigned+commandFields.key.offset)===key)
                    stock.push(key);
            }
            // Rebinding an ordinary key after removing it moves it ahead of stock keys.
            if(active.size>1 && (extensions[coveredBindingsExtension] || stock.length || moved.length || needsOrder || restoredLayoutOrder(keys,out.directionKeyLayout,active.has(32),env.configuredViReset)))
                extensions[bindingOrderExtension]={keys,...stock.length&&{stock},...moved.length&&{moved}};
            if(missing.length)(extensions[bindingOrderExtension]??={}).missing=missing;
        }
    });
    for(const line of optionLines(env,'count_autocompletions','all_options_autocomplete')){
        const match=/^AUTOCOMPLETE=(!?)(.+)$/.exec(line);
        if(!match)throw Error('Unrepresentable command autocomplete '+line);
        (out.commandAutocompletions??=[]).push({command:match[2],...!match[1]&&{enabled:true}});
    }
    return out;
}

function optionBits(G,f,i,out,writing) {
    booleans(f,out,writing,{acoustics:'acoustics',armorStatus:'armorstatus',autoDig:'autodig',autoQuiver:'autoquiver',autoOpen:'autoopen',
        beginner:'beginner',mailEnabled:'biff',bonesEnabled:'bones',confirmTameAttack:'confirm',darkRoom:'dark_room',debugMode:'debug',
        showOwnScores:'end_own',exploreMode:'explore',goldUsesUnknownClass:'goldX',helpEnabled:'help',tipsEnabled:'tips',tutorialEnabled:'tutorial',
        ignoreInterrupts:'ignintr',implicitUncursed:'implicit_uncursed',insuranceCheckpoint:'ins_chkpt',constantInventoryLetters:'invlet_constant',
        litCorridor:'lit_corridor',mentionDecor:'mention_decor',mentionWalls:'mention_walls',timedDelay:'nap',pickup:'pickup',pickupStolen:'pickup_stolen',
        pickupThrown:'pickup_thrown',pushOldWeapon:'pushweapon',quickFarsight:'quick_farsight',restOnSpace:'rest_on_space',safePet:'safe_dog',
        safeWait:'safe_wait',showExperience:'showexp',showScore:'showscore',showVersion:'showvers',silentBell:'silent',sortInventory:'sortpack',
        sparkleEffects:'sparkle',standoutMore:'standout',terrainStatus:'terrainstatus',showTime:'time',tombstone:'tombstone',verboseCombat:'verbose',
        weaponStatus:'weaponstatus',showHeroAsRace:'showrace',travelCommandEnabled:'travelcmd',fruitCreated:'made_fruit'});
    booleans(i,out,writing,{commandAssistance:'cmdassist',fireAssist:'fireassist',autoDescribe:'autodescribe',eightBitInput:'wc_eight_bit_input',
        inventorySelectionMenus:'force_invmenu',locationCommandMenu:'herecmd_menu',queryMenus:'query_menu',popupDialogs:'wc_popup_dialog',
        showDamageMessages:'showdamage',showPriceQuotes:'pricequotes',extendedCommandMenu:'extmenu'});
    booleans(G('a11y','struct accessibility_data'),out,writing,{accessibleMessages:'accessiblemsg',announceMonsterSpots:'mon_notices',
        announceMonsterMovement:'mon_movement',announceMapChanges:'glyph_updates'});
}

const messageActions=['show','suppress repeats','hide','stop for acknowledgement'];

// Existing command nodes keep their list position when C rebinds them.
function restoreBindingOrder(env,cmd,bytes,includeHidden=false,stock,moved) {
    if(bytes.size<2)return;
    const fields=cmdAbi.records.Cmd_bind.fields, commands=cmdAbi.records.ext_func_tab.fields;
    const view=env.memory.view, nodes=[], indices=[], visible=new Map();
    for(let p=Number(cmd.cmdbinds);p;p=Number(view.getBigUint64(p+fields.next.offset,true))){
        const byte=view.getUint8(p+fields.key.offset), command=Number(view.getBigUint64(p+fields.cmd.offset,true));
        if(moved?.delete(byte)){
            if(!command)throw Error('Invalid moved binding');
            const changes=env.commandBindingChanges??=new Map();
            const prior=changes.get(byte)??{original:command,command,layout:env.commandBindingLayout(byte)};
            changes.set(byte,{...prior,moved:true});
        }
        if(stock?.has(byte)){
            if(!command || view.getUint8(command+commands.key.offset)!==byte)throw Error('Invalid stock binding');
            view.setUint8(p+fields.userbind.offset,1);
            stock.delete(byte);
        }
        if(bytes.has(byte) && (includeHidden || (command && view.getUint8(p+fields.userbind.offset) && view.getUint8(command+commands.key.offset)!==byte))){
            indices.push(nodes.length);
            visible.set(byte,p);
        }
        nodes.push(p);
    }
    if(stock?.size)throw Error('Missing stock binding');
    if(moved?.size)throw Error('Missing moved binding');
    const keys=[...bytes.keys()];
    if(!includeHidden)keys.reverse(); // The changed-bindings menu traverses the list in reverse order.
    const ordered=keys.filter(byte=>visible.has(byte)).map(byte=>visible.get(byte));
    if(indices.every((index,i)=>nodes[index]===ordered[i]))return;
    indices.forEach((index,i)=>{nodes[index]=ordered[i];});
    nodes.forEach((p,i)=>view.setBigUint64(p+fields.next.offset,BigInt(nodes[i+1]??0),true));
    cmd.cmdbinds=nodes[0];
}

export function writeOptions(env,saved,extensions) {
    const G=gameGlobals(env), f=G('flags','struct flag'), i=G('iflags','struct instance_flags');
    if(extensions?.[soundOptionExtension])i.sounds=Number(extensions[soundOptionExtension].enabled);
    const oldPad=i.num_pad, oldMode=i.num_pad_mode, oldRest=f.rest_on_space;
    optionBits(G,f,i,saved,true);
    const index=(group,key)=>enums[group].findIndex(row=>row.key===key);
    f.paranoia_bits=Number(saved.paranoidConfirmations);f.versinfo=Number(saved.versionComponents);
    f.autounlock=Number(saved.autoUnlockActions);f.pile_limit=saved.pileLimit;
    f.end_top=saved.scoreListTop;f.end_around=saved.scoreListAround;i.msg_history=saved.messageHistoryLimit;
    f.pickup_burden=enumIndex('burden',saved.pickupBurden);f.vanq_sortmode=index('vanquishedSort',saved.vanquishedSort);
    f.pantheon=enumIndex('pantheon',saved.selectedPantheon);f.suppress_alert=0n;
    if(saved.suppressAlertsBefore){
        const parts=saved.suppressAlertsBefore.split('.');
        if(parts.length!==3 || parts.some(n=>!/^(?:0|[1-9][0-9]{0,2})$/.test(n) || Number(n)>255)
            || saved.suppressAlertsBefore==='0.0.0')throw Error('Invalid Livesnap alert version');
        f.suppress_alert=parts.reduce((v,n,j)=>v|(BigInt(n)<<BigInt(24-j*8)),0n);
    }
    f.discosort='osca'.charCodeAt(index('discoverySort',saved.discoverySort));
    f.sortloot='nlf'.charCodeAt(index('lootSort',saved.lootSort));f.menu_style=enumIndex('menuStyle',saved.menuStyle);
    f.lootabc=index('lootLetterStyle',saved.lootLetterStyle);f.runmode=enumIndex('runDisplayMode',saved.runDisplayMode);
    for(const [a,keys] of [[f.inv_order,saved.inventoryClassOrder],[f.pickup_types,saved.pickupClasses??[]]]) {
        keys.forEach((key,j)=>{a[j]=enumIndex('objectClass',key);});a[keys.length]=0;
    }
    transferDisclosure(f.end_disclose,saved.disclosurePolicy,true);
    const layout=layouts.indexOf(saved.directionKeyLayout);
    i.num_pad=Number(layout>=0);i.num_pad_mode=layout>=0?layout:Number(saved.directionKeyLayout==='vi with y-z swap');
    i.menuinvertmode=invertModes.indexOf(saved.menuInvertBehavior??invertModes[1]);
    i.prevmsg_window=({'single message':'s','combination':'c','full history':'f','reversed history':'r'}[saved.previousMessageDisplay??'single message']).charCodeAt(0);
    f.nopick_dropped=Number(!saved.pickupDropped);i.status_updates=Number(saved.statusUpdates!==false);
    if('altmeta' in i)i.altmeta=Number(!!saved.combineMetaEscape);
    const call=(name,...args)=>env.resolve(name)(...args);
    const bindingState=extensions?.[coveredBindingsExtension];
    const order=extensions?.[bindingOrderExtension];
    const bindings=saved.commandBindings??[];
    // With an explicit vi reset either Space position can occur, including in older saves.
    if(order && !bindingState && !order.stock && !order.moved
        && !(env.configuredViReset && layout<0 && !i.num_pad_mode && order.keys)
        && !bindings.some(bind=>bind.command!=='nothing') && !restoredLayoutOrder(order.keys??order.missing,saved.directionKeyLayout))
        throw TypeError('Invalid Livesnap binding order');
    if (oldPad!==i.num_pad || oldMode!==i.num_pad_mode || oldRest!==f.rest_on_space || (env.configuredViReset && !order?.keys))
        call('reset_commands',0);
    const spellings=patternSpellings(bindings,extensions,bindingBytesExtension,'command');
    if(bindings.length || saved.commandAutocompletions?.length || bindingState || order) {
        const commands=new Map(), addresses=(bindingState || order?.missing) && new Map(), bytes=new Map(), completions=new Set();
        const {fields,size}=cmdAbi.records.ext_func_tab, view=env.memory.view;
        for(let at=env.requireGlobal('extcmdlist');;at+=size){
            const name=Number(view.getBigUint64(at+fields.ef_txt.offset,true));
            if(!name)break;
            const flags=view.getUint32(at+fields.flags.offset,true);
            if(flags&64)continue;
            const command=env.memory.readString(name);
            commands.set(command,flags);
            addresses?.set(command,at);
        }
        for(let index=bindings.length-1;index>=0;index--){
            const {key,command}=bindings[index], original=spellings?.get(index);
            const bytesToBind=original??encodeNativeText(command);
            const byte=key===' '?32:key==='M- '?160:call('txt2key',env.services.literal(key));
            const match=/^([^()]+)(?:\(([\s\S]+)\))?$/.exec(command);
            const flags=match?commands.get(match[1]):undefined;
            const param=match?.[2] && bytesToBind.slice(match[1].length+1,-1);
            if(!/^(?:[ -~]|(?:M-)?\^[ -~]|M-[ -~]|<(?:space|enter|esc|del)>)$/.test(key)
                || !byte || bytes.has(byte) || (command!=='nothing' && (flags===undefined
                    || Boolean(flags&16384)!==Boolean(param) || param?.includes('\0')
                    || (param?.length>30 && (original!==undefined || decodeNativeText(param.slice(0,30))!==match[2]))))
                || !call('bind_key',byte,env.services.literal(bytesToBind),1))throw Error('Invalid command binding '+key);
            bytes.set(byte,command);
        }
        for(const key of order?.missing??[]){
            if(bytes.get(key)!=='toggle((null))')throw Error('Invalid missing binding parameter');
            call('cmdbind_add',key,addresses.get('toggle'),1);
        }
        if(bindingState){
            const changes=env.commandBindingChanges??=new Map();
            const address=name=>name==='nothing' ? 0 : addresses.get(name);
            if(bytes.get(178)==='nothing' && releasedMetaDigits(bindingState))changes.delete(178);
            const coveredSlots=new Set();
            for(const [kind,rows] of Object.entries(bindingState))for(const {byte,command,original,layout,swapped} of rows){
                const cmd=address(command), prior=address(original);
                if(cmd===undefined || (original!==undefined && prior===undefined))throw Error('Invalid saved command binding');
                if(kind==='assignments')continue;
                if(kind==='backups' && emptyDirection(i,byte) && !cmd && (!bytes.has(byte) || (byte>127 || viDirections.includes(byte) || zKeys.includes(byte)) && bytes.get(byte)==='nothing')){
                    call('cmdbind_add',byte,0,0);
                    continue;
                }
                if(kind!=='released'){
                    const target=swapped ? pairedLayoutKey(byte,layout,env.commandBindingLayout(byte)) : byte;
                    const slot=target && coveredSlot(env,target,kind==='backups');
                    if(!slot || coveredSlots.has(slot) || (byte===32 && !f.rest_on_space && kind!=='backups'))
                        throw Error('Invalid covered command key');
                    coveredSlots.add(slot);
                    env.memory.view.setBigUint64(slot,BigInt(cmd),true);
                    // An empty Space node would overwrite the restored backup on the next layout change.
                    if(byte===32 && !f.rest_on_space && !bytes.has(byte))call('bind_key',byte,env.services.literal('nothing'),0);
                    if(kind==='backups')continue;
                }else{
                    if(!cmd || ((commands.get(command)&16384) ? bytes.has(byte) : bytes.get(byte)!==command))
                        throw Error('Invalid released command binding');
                    call('cmdbind_add',byte,cmd,0);
                    // A released Y/Z backup can outlive the explicit assignment that created it.
                    if(original===undefined){
                        const swapped=Boolean(i.num_pad_mode&1);
                        const wrongLayout=byte===32 ? f.rest_on_space : keypadDirections.includes(byte) ? i.num_pad : !i.num_pad &&
                            (viDirections.includes(byte) || swapped!==northwestKeys.includes(byte));
                        if(wrongLayout)throw Error('Invalid released layout default');
                        // The same byte may still own a change hidden on its swapped partner.
                        if(!bindingState.covered?.some(c=>c.byte===byte))changes.delete(byte);
                        continue;
                    }
                }
                changes.set(byte,{command:cmd,original:prior,layout});
            }
            if(bindingState.assignments){
                const affected=new Set();
                for(const {byte,layout,command,original,moved} of bindingState.assignments){
                    if(byte===178 || keypadHistory(env,byte,layout,address(command),address(original))
                        || (moved && movedDirection(byte))
                        || (command==='nothing' && original!=='nothing' && clearedMetaDigit(env,byte,layout))){affected.add(byte);continue;}
                    const partner=pairedLayoutKey(byte);
                    const paired=pairedLayoutKey(byte,layout,env.commandBindingLayout(byte));
                    if(partner && (byte<128 || paired && !keypadDirections.includes(byte&127)
                        || original!=='nothing' && command==='nothing' && bindingState.assignments.some(r=>r.byte===partner))){
                        affected.add(byte);affected.add(partner);continue;
                    }
                    if(paired && [byte,paired].some(key=>bytes.get(key)?.split('(')[0]===command)){
                        affected.add(byte);affected.add(paired);
                    }
                }
                for(const byte of affected)changes.delete(byte);
                for(const {byte,command,original,layout,moved} of bindingState.assignments){
                    if(!affected.has(byte))throw Error('Invalid saved assignment history');
                    // The option's Wait and the bindable Wait have different native addresses.
                    const prior=byte===32 && original==='wait' ? env.requireGlobal('cmd.update_rest_on_space.restonspace') : address(original);
                    changes.set(byte,{command:address(command),original:prior,layout,...moved && {moved}});
                }
            }
        }
        // A layout reset can leave an empty Space node that would capture the next rebind.
        // Without an explicit order, a saved empty Space could only have been first.
        const head=Number(G('gc').Cmd.cmdbinds), space=boundCommand(env,32);
        if(!f.rest_on_space && !bytes.has(32) && (order?.keys ? !order.keys.includes(32)
            : space===null && env.memory.HEAPU8[head+cmdAbi.records.Cmd_bind.fields.key.offset]!==32))
            call('bind_key',32,env.services.literal('nothing'),0);
        if(order?.keys?.includes(32) && !f.rest_on_space && space===undefined)call('cmdbind_add',32,0,0);
        if(order?.keys)restoreBindingOrder(env,G('gc').Cmd,new Set(order.keys),true,
            order.stock && new Set(order.stock),order.moved && new Set(order.moved));
        restoreBindingOrder(env,G('gc').Cmd,bytes);
        for(const {command,enabled} of saved.commandAutocompletions??[]){
            const flags=commands.get(command);
            // AUTOCOMP_ADJ marks commands whose current setting differs from the ruleset default.
            const defaultEnabled=Boolean(flags&2)!==Boolean(flags&0x2000);
            if(flags===undefined || completions.has(command) || command==='undo' || command==='redo'
                || Boolean(enabled)===defaultEnabled)throw Error('Invalid command autocomplete '+command);
            completions.add(command);
            call('parseautocomplete',env.services.literal(command),Number(!!enabled));
        }
    }
    const V=createNativeRecordViews(env);
    for(const [name,owner,field,type,release] of [
            ['autopickupExceptions',G('ga'),'apelist','struct autopickup_exception','free_autopickup_exceptions'],
            ['messageRules',G('gp'),'plinemsg_types','struct plinemsg_type','msgtype_free']]){
        if(owner[field])call(release);
        const rules=saved[name]??[], spellings=patternSpellings(rules,extensions,rulePatternExtensions[name]);
        for(let index=rules.length-1;index>=0;index--){
            const entry=rules[index];
            if(entry.pattern.includes('\0'))throw Error('Invalid '+name+' expression');
            const node=V.record(type,env.memory.calloc(1,env.ctypes.size(type)));
            const pattern=env.services.literal(spellings?.get(index)??encodeNativeText(entry.pattern));
            node.regex=call('regex_init');
            if(!call('regex_compile',pattern,env.address(node.regex)))throw Error('Invalid '+name+' expression');
            node.pattern=call('dupstr',pattern);
            if(name==='autopickupExceptions')node.grab=Number(entry.action==='always pick up');
            else node.msgtype=messageActions.indexOf(entry.action);
            node.next=owner[field];owner[field]=node;
        }
    }
}
