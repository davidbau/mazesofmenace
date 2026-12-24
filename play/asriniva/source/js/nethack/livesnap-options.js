import { patternSpellings, savePattern } from './livesnap-menu-options.js';
import { transferList, snap, defs, scalars, scalarFields, decodeNativeText, encodeNativeText, enumKey, enumIndex, invalid, invalidState } from './livesnap-state.js';

// Option names from optlist.h and their fields in struct instance_flags.
// Native bytes in the order of the version-1 disclosure choices.
const disclosures=defs.disclosurePolicy.required;
const policyKeys='-+yn#?', policies=defs.disclosurePolicy.properties.inventory.enum;
function transferDisclosure(bytes,policy,writing) {
    disclosures.forEach((key,n)=>{
        const i=writing ? policies.indexOf(policy[key]) : policyKeys.indexOf(String.fromCharCode(bytes[n]));
        if(i<0 || (policies[i].endsWith(' order') && key!=='vanquished' && key!=='genocided'))
            invalidState('disclosure policy');
        if(writing)bytes[n]=policyKeys.charCodeAt(i);
        else policy[key]=policies[i];
    });
}
const keypadDirections=[49,50,51,52,54,55,56,57];
function restoredLayoutOrder(keys,layout,spaceBound,viReset) {
    // Explicit number_pad:0 also resets vi. Each reset toggles the empty Space slot.
    const space=keys.indexOf(32);
    if(space>0 || (!spaceBound && space!==(viReset || layout && layout!==vi?0:-1)))return true;
    if(layouts.includes(layout)){
        // After reset_commands releases the vi directions, these keypad defaults normally appear as j, ^N, N, ^L, l, u, k, h.
        const positions=[106,14,78,12,108,117,107,104].map(key=>keys.indexOf(key)).filter(i=>i>=0);
        if(positions.some((position,i)=>i>0 && position<positions[i-1]))return true;
    }
    // Leaving swapped vi reinserts Ctrl-Z before z. A fresh command table has z first.
    return layout!==swappedVi && keys.includes(26) && keys.indexOf(26)<keys.indexOf(122);
}
const northwestKeys=[25,89,121];
export const zKeys=[26,90,122];
export const yzKeys=[...northwestKeys,...zKeys];
export const layoutKeys=[...yzKeys,...keypadDirections];
const metaYZ=key=>key>127 && yzKeys.includes(key&127);
// Retain empty nodes that can be reused by a later rebind or layout swap.
const emptyDirection=(directions,byte)=>byte!==32 && backupKey(byte) && !directions.includes(byte);
export const viDirections=[...'bhjklnu'].flatMap(ch=>[ch.charCodeAt(0),ch.toUpperCase().charCodeAt(0),ch.charCodeAt(0)&31]);
// Only keypad directions have Meta backups. PC Meta-0 can be moved but
// never has a direction backup, and Space has its own backup slot.
const backupKey=byte=>byte===32 || viDirections.includes(byte) || yzKeys.includes(byte) || keypadDirections.includes(byte&127);
export const directionBinding=byte=>byte===176 || byte!==32 && backupKey(byte);
const orderedKey=(keys,key,cmd)=>cmd || key===32 || emptyDirection(keys,key);
const movable=byte=>byte!==32 && !metaYZ(byte);
const layoutAssignment=byte=>directionBinding(byte) || metaYZ(byte);
const releasedMetaDigits=state=>state?.backups?.some(row=>row.byte!==178 && keypadDirections.includes(row.byte-128) && row.command==='nothing');
const choices=defs.gameplayFlags.properties;
const [vi,swappedVi,...layouts]=choices.directionKeyLayout.enum;
const crashTextOptions = ['crash_email','crash_name'];

export function readCrashOptions(env) {
    const gc=env.globals.gc, state={crash_urlmax:gc.crash_urlmax};
    for (const key of crashTextOptions) state[key]=gc[key] ? env.memory.readString(Number(gc[key])) : null;
    return state;
}

export function writeCrashOptions(env, state) {
    const gc=env.globals.gc;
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
        const f=env.globals.flags;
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
                const [,name,state]=match, enabled=state==='on';
                (toggles ??= {})[name]=enabled;
                if (name==='guicolor') display.guiColor=enabled;
                if (name==='wraptext') display.wrapText=enabled;
                if (name==='ascii_map' || name==='tiled_map') {
                    display.asciiMap=(name==='ascii_map')===enabled;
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
    if (toggles) {
        display.backgroundColors=toggles.bgcolors;
        display.pendingRedraw=display.pendingGlyphReset=false;
    }
    return {toggles,messages,parsed,ambiguous,display};
}

export function conditionRows(env,botl) {
    const views=env.views, at=env.requireGlobal('condtests');
    return Array.from({length:botl.CONDITION_COUNT}, (_,i) =>
        views.record('struct condtests_t', at + i*botl.condtests_tSize));
}

export const mapOptionFields = {
    backgroundColors:'bgcolors', guiColor:'wc2_guicolor', wrapText:'wc2_wraptext', asciiMap:'wc_ascii_map', tiledMap:'wc_tiled_map'
};
function booleanOptions(flags,fields) {
    return Object.fromEntries(Object.entries(fields).map(([name,field]) => [name,Boolean(flags[field])]));
}
export function readMapOptionState(env) {
    const G=env.globals, options=G.go, flags=G.iflags;
    return {...booleanOptions(flags,mapOptionFields),
        pendingRedraw:Boolean(options.opt_need_redraw), pendingGlyphReset:Boolean(options.opt_need_glyph_reset)};
}
export const wizardOptionFields = Object.fromEntries(scalarFields(`debug_hunger debug_mongen debug_overwrite_stairs
    menu_tab_sep monpolycontrol:mon_polycontrol montelecontrol:mon_telecontrol
    sanity_check travel_debug:trav_debug wizmgender wizweight`));
export const readWizardOptions = env => booleanOptions(env.globals.iflags,wizardOptionFields);

export function optionLines(env,counter,writer,prefix) {
    if(!env.resolve(counter)())return [];
    return env.transport.scoped(()=>{
        const at=env.transport.stackAlloc(env.ctypes.size('struct strbuf'));
        env.invoke('strbuf_init', at);
        try {
            env.resolve(writer)(at);
            const {str}=env.strbuf(at);
            if(!str)return [];
            const text=env.memory.readString(str).trimEnd();
            if(!text.startsWith(prefix))throw Error('Unexpected option '+text);
            // Status titles can contain newlines. Split only at the next directive.
            return text.slice(prefix.length).split('\n'+prefix);
        } finally {env.invoke('strbuf_empty', at);}
    });
}

export function autocompletions(env) {
    return optionLines(env,'count_autocompletions','all_options_autocomplete','AUTOCOMPLETE=');
}

// Both the live binding list and Undo checkpoints use the same native layouts.
export const commandAt = (env, at) => env.views.record('struct ext_func_tab', at);

function* commandTable(env) {
    const size = env.ctypes.size('struct ext_func_tab');
    for (let at = env.requireGlobal('extcmdlist'); ; at += size) {
        const entry = commandAt(env, at);
        if (!entry.ef_txt) return;
        yield entry;
    }
}

export function commandName(env, at) {
    const p = at && commandAt(env, at).ef_txt;
    return p ? env.memory.readString(p) : null;
}

// Read one native node per key in list order. Empty slots and explicit
// bindings to a command's original key are hidden by the changed-key menu.
function* bindingNodes(env) {
    for (let node = env.globals.gc.Cmd.cmdbinds; node; node = node.next) yield node;
}

export function boundCommand(env, byte) {
    const node = env.views.record('struct Cmd_bind', env.invoke('cmdbind_get', byte));
    if (node) return commandName(env, node.cmd);
}

// reset_commands saves walk, run and rush for each of eight directions.
function movementKeys(env) {
    const at=env.requireGlobal('cmd.reset_commands.back_dir_key');
    return env.memory.HEAPU8.subarray(at,at+24);
}

// LiveSnap rebuilds the list, including empty slots and movement backups.
// Check the actual commands and parameters too before continuing private replay.
export function undoKeyBindings(env, saved) {
    const base = env.requireGlobal('extcmdlist'), space = env.requireGlobal('cmd.update_rest_on_space.restonspace');
    // Keep null and the standalone Space command distinct from every relative address.
    const offset = p => !p ? null : p === space ? true : p - base;
    const backup = env.requireGlobal('cmd.reset_commands.back_dir_cmd'), {pointer} = env.transport;
    const state = [env.globals.gc.Cmd.extcmd_char, ...movementKeys(env)];
    for (let at = backup; at < backup + 24 * 8; at += 8)
        state.push(offset(pointer(at)));
    state.push(offset(pointer(coveredSlot(env,32))));
    for (const {key,cmd,userbind,param} of bindingNodes(env))
        state.push(key, offset(cmd?.address), userbind, param && env.memory.readString(param));
    const bindings = JSON.stringify(state);
    if (!saved) return {base, space, bindings, changes: [...(env.commandBindingChanges ?? [])]};
    if (bindings !== saved.bindings) throw Error('Replay checkpoint changed command binding');
    // Only the edit history still refers to the old command table.
    const relocate = p => !p ? 0 : p === saved.space ? space : base + (p - saved.base);
    env.commandBindingChanges = new Map(saved.changes.map(([key, change]) =>
        [key, {...change, original: relocate(change.original), command: relocate(change.command)}]));
}

// Without layouts, return the partner for any supported key swap.
function pairedLayoutKey(byte, before, after) {
    const ascii=byte & 127;
    const swaps=mode=>before===undefined || (before===mode)!==(after===mode);
    if(yzKeys.includes(ascii) && swaps('vi swapped y/z'))return byte+(zKeys.includes(ascii)?-1:1);
    if(!swaps('phone digit'))return 0;
    return ascii>=49 && ascii<=51 ? byte+6 : ascii>=55 && ascii<=57 ? byte-6 : 0;
}

// Keypad run and rush share a byte. On release, the first backup determines
// whether the second empty backup removes a node or inserts an empty one.
export function coveredSlot(env, byte, allowShared=false) {
    if (byte === 32) return env.requireGlobal('cmd.update_rest_on_space.unrestonspace');
    const keys = movementKeys(env), slot = keys.indexOf(byte);
    return slot < 0 || !allowShared && keys.lastIndexOf(byte)!==slot ? 0 : env.requireGlobal('cmd.reset_commands.back_dir_cmd') + 8 * slot;
}

function classes(env,field) {
    return Array.from(env.memory.readString(field.address),c=>enumKey('objectClass',c.charCodeAt(0)));
}

export function readOptions(env, extensions, toggles) {
    const G=env.globals, f=G.flags, i=G.iflags;
    if(extensions && env.configuredSounds!==undefined && Boolean(i.sounds)!==(toggles?.sounds ?? env.configuredSounds))
        extensions[snap.soundOption]={enabled:Boolean(i.sounds)};
    const out={suppressAlertsBefore:f.suppress_alert?
        [24n,16n,8n].map(n=>String(f.suppress_alert>>n&255n)).join('.'):'',
        inventoryClassOrder:classes(env,f.inv_order),disclosurePolicy:{}};
    transferOptions(G,f,i,out,false);
    if(i.num_pad)out.directionKeyLayout=layouts[i.num_pad_mode&3];
    else if(i.num_pad_mode&1)out.directionKeyLayout=swappedVi;
    if(!f.nopick_dropped)out.pickupDropped=true;
    if(f.pickup_types[0])out.pickupClasses=classes(env,f.pickup_types);
    transferRules(env,G,out,extensions);
    const {alternateCommandBindings:alternates,commandBindingChanges:edits,commandBindingLayout:layoutFor}=env;
    if(alternates?.size || edits?.size || env.invoke('count_bind_keys'))env.transport.scoped(()=>{
        const buf=env.transport.stackAlloc(128);
        const {pointer}=env.transport;
        const nameOf=cmd=>cmd ? commandName(env,cmd) : 'nothing';
        // Keep the first visible command for each byte in native traversal order.
        const bindings=new Map();
        const remember=(kind,byte,command,change={},swapped=false)=>{
            const state=extensions[snap.covered]??={};
            (state[kind]??=[]).push({byte,command,...change.original!==undefined&&{original:nameOf(change.original),layout:change.layout},
                ...swapped&&{swapped},...kind==='assignments' && change.moved && directionBinding(byte) && {moved:true}});
        };
        const active=new Map(), keys=[], present=new Uint8Array(256);
        const directions=movementKeys(env), inactive=i.num_pad ? viDirections : keypadDirections;
        // Keep parameters intact, including embedded newlines. The native menu
        // prints a missing parameter as "(null)" but a later command still needs null.
        const text=(cmd,param)=>nameOf(cmd)+(param===undefined?'':'('+(param??'(null)')+')');
        for(const {key:byte,cmd,userbind,param} of bindingNodes(env)){
            present[byte]=1;
            if(!orderedKey(directions,byte,cmd))continue;
            if(!cmd && byte!==32){
                if(!extensions)continue;
                remember('backups',byte,'nothing');
            }
            keys.push(byte);
            if(!cmd && (byte===32 || byte>127))continue;
            const command=cmd?.address??0, alias=cmd && cmd.key!==byte;
            const assigned=userbind && command;
            const argument=cmd?.flags&16384 ? param ? env.memory.readString(param) : null : undefined;
            if(assigned && alias)bindings.set(byte,text(command,argument));
            active.set(byte,{command,assigned,alias,argument});
        }
        for(const {key:byte} of commandTable(env)){
            if(byte && !present[byte])bindings.set(byte,'nothing');
        }
        const sorted=entries=>[...entries].sort(([a],[b])=>a-b);
        const changes=sorted(edits??[]);
        const tracked=new Map(changes);
        // Space already has its live binding and rest_on_space backup. Only explicit removal needs tracking.
        if(tracked.get(32)?.command)tracked.delete(32);
        const coveredKeys=new Set();
        if(extensions)for(const [byte,change] of tracked){
            let coveredByte=byte, slot=coveredSlot(env,byte);
            const layout=layoutFor(byte), paired=pairedLayoutKey(byte,change.layout,layout);
            // reset_commands swaps existing pairs before taking the backup.
            if(paired && (!slot || pointer(slot)!==change.command)){
                if(tracked.get(paired)?.command===change.command)continue;
                coveredByte=paired;
                slot=coveredSlot(env,paired);
            }
            const node=active.get(coveredByte);
            // A swapped direction can hide the explicit removal of its original command.
            if(slot && pointer(slot)===change.command && node
                && (change.command || byte===32 || alternates?.has(coveredByte)
                    || (i.num_pad && change.original && keypadDirections.includes(byte))
                    || (!i.num_pad && change.original && (paired || viDirections.includes(byte) && change.layout==='keypad'
                        && node.command!==change.original)))
                && (node.command!==change.command || change.layout!==layout)
                && (byte!==32 || f.rest_on_space)){
                coveredKeys.add(coveredByte);
                remember('covered',byte,nameOf(change.command),change,coveredByte!==byte);
            }
        }
        // Rebinding a movement key changes its visible command, leaving its backup intact.
        const nonDefault=(byte,cmd)=>{
            const alternate=alternates?.get(byte);
            return alternate ? cmd!==alternate : cmd && commandAt(env,cmd).key!==byte;
        };
        // Keypad run and rush share a slot. A Y/Z swap can also hide the
        // stock Z command on Y, or an empty slot where Z normally lives.
        if(extensions)for(const byte of new Set([32,...directions])){
            if(coveredKeys.has(byte))continue;
            const cmd=pointer(coveredSlot(env,byte,true));
            const changed=northwestKeys.includes(byte) ? !!cmd
                : zKeys.includes(byte) ? !cmd || commandAt(env,cmd).key!==byte
                : nonDefault(byte,cmd);
            if(changed)remember('backups',byte,nameOf(cmd));
        }
        extensions?.[snap.covered]?.backups?.sort((a,b)=>a.byte-b.byte);
        for(const byte of [32,...inactive]){
            const {command:cmd,assigned}=active.get(byte)??{};
            if(cmd && nonDefault(byte,cmd) && !assigned
                && (tracked.get(byte)?.command!==cmd || tracked.get(byte)?.original===cmd))
                tracked.set(byte,{command:cmd});
        }
        // The live Y/Z command can differ from its last assignment after a layout swap.
        for(const byte of yzKeys)if(emptyDirection(directions,byte)){
            const node=active.get(byte);
            if(node?.alias)tracked.set(byte,{command:node.command});
        }
        for(const [byte] of alternates??[])
            if(!active.has(byte))tracked.set(byte,{});
        for(const [byte,change] of sorted(tracked)){
            // Explicit aliases and removed stock commands are already listed.
            if(bindings.has(byte))continue;
            const {command:cmd,assigned,argument}=active.get(byte)??{};
            if(!cmd){
                if(zKeys.includes(byte) || alternates?.has(byte) || byte===32 && f.rest_on_space
                    || directions.includes(byte) || byte===176 && i.num_pad && (i.num_pad_mode&1))
                    bindings.set(byte,'nothing');
                continue;
            }
            // Switching layouts can restore a command with its userbind flag cleared.
            if(assigned ? zKeys.includes(byte) && layoutFor(byte)==='vi'
                : cmd!==change.command || coveredKeys.has(byte))continue;
            if(cmd===change.original && !(change.moved && !assigned && cmd!==alternates?.get(byte)
                && inactive.includes(byte) && change.layout===(i.num_pad?'keypad':'vi')))continue;
            if(extensions && (!assigned || argument===null))remember('released',byte,nameOf(cmd),change);
            if(argument!==null)bindings.set(byte,text(cmd,argument));
            else if(!extensions)throw Error('Unrepresentable command binding: '+nameOf(cmd)+' has lost its parameter');
        }
        if(bindings.size)out.commandBindings=Array.from(bindings,([byte,text],index)=>({
            key:env.memory.readString(Number(env.invoke('key2txt',byte,buf))),
            command:savePattern(text,extensions,snap.bindingBytes,index)
        }));
        // Rebinding the visible key on import can attribute a swapped assignment to its partner.
        if(extensions){
            for(const [byte,change] of changes)
                if(layoutAssignment(byte) || byte===32 && change.original)
                    remember('assignments',byte,nameOf(change.command),change);

            const stock=[], moved=[], missing=[];
            let passedExisting=false, needsOrder=false;
            for(const [key,{assigned,alias,argument}] of active){
                const change=tracked.get(key);
                if(assigned && argument===null)missing.push(key);
                // Space already retains its list position through the option backup or assignment.
                if(assigned && change?.moved && movable(key))moved.push(key);
                // Import prepends aliases on unused keys. A layout switch can put movement keys ahead of them.
                if(assigned && ((change && !change.original && change.command===assigned)
                    || metaYZ(key)
                    || ((i.num_pad || (i.num_pad_mode&1)) && northwestKeys.includes(key))))needsOrder ||= passedExisting;
                else if(key!==32 || !f.rest_on_space || assigned)passedExisting=true;
                if(assigned && !alias)stock.push(key);
            }
            // Rebinding an ordinary key after removing it moves it ahead of stock keys.
            if(stock.length || moved.length || active.size>1 && (extensions[snap.covered] || needsOrder || restoredLayoutOrder(keys,out.directionKeyLayout,active.has(32),env.configuredViReset)))
                extensions[snap.bindingOrder]={keys,...stock.length&&{stock},...moved.length&&{moved}};
            if(missing.length)(extensions[snap.bindingOrder]??={}).missing=missing;
        }
    });
    for(const command of autocompletions(env))
        (out.commandAutocompletions??=[]).push(command.startsWith('!') ? {command:command.slice(1)} : {command,enabled:true});
    return out;
}

// Choices use schema order unless the native option stores a byte or a sparse code.
export function transferChoices(writing,properties,row,fields) {
    for(const [owner,key,field,encoding] of fields) {
        const codes=typeof encoding==='string' ? Array.from(encoding,c=>c.charCodeAt(0)) : encoding;
        const spec=properties[key], values=spec.enum??defs['enum_'+key].enum;
        if(writing) {
            const index=values.indexOf(row[key]??spec.default);
            owner[field]=codes?.[index]??index;
        } else {
            const raw=owner[field], index=codes ? codes.indexOf(raw) : field==='lootabc' ? Number(!!raw) : raw;
            if(values[index]!==spec.default)row[key]=values[index];
        }
    }
}

// i selects instance flags, a selects accessibility. pickupDropped is inverted.
const optionFields = {
    main: `acoustics:?acoustics
        autoDig:?autodig
        autoQuiver:?autoquiver
        autoOpen:?autoopen
        beginner:?beginner
        mailEnabled:?biff
        bonesEnabled:?bones
        confirmTameAttack:?confirm
        debugMode:?debug
        exploreMode:?explore
        helpEnabled:?help
        tipsEnabled:?tips
        tutorialEnabled:?tutorial
        ignoreInterrupts:?ignintr
        insuranceCheckpoint:?ins_chkpt
        constantInventoryLetters:?invlet_constant
        mentionDecor:?mention_decor
        mentionWalls:?mention_walls
        timedDelay:?nap
        pickup:?pickup
        pickupStolen:?pickup_stolen
        pickupThrown:?pickup_thrown
        pushOldWeapon:?pushweapon
        quickFarsight:?quick_farsight
        restOnSpace:?rest_on_space
        safePet:?safe_dog
        safeWait:?safe_wait
        armorStatus:?armorstatus
        darkRoom:?dark_room
        goldUsesUnknownClass:?goldX
        implicitUncursed:?implicit_uncursed
        litCorridor:?lit_corridor
        showOwnScores:?end_own
        showExperience:?showexp
        showScore:?showscore
        showVersion:?showvers
        silentBell:?silent
        sortInventory:?sortpack
        sparkleEffects:?sparkle
        standoutMore:?standout
        terrainStatus:?terrainstatus
        showTime:?time
        tombstone:?tombstone
        verboseCombat:?verbose
        weaponStatus:?weaponstatus
        showHeroAsRace:?showrace
        travelCommandEnabled:?travelcmd
        fruitCreated:?made_fruit
        paranoidConfirmations:$paranoia_bits
        versionComponents:$versinfo
        autoUnlockActions:$autounlock
        pileLimit:pile_limit
        scoreListTop:end_top
        scoreListAround:end_around`,
    i: `commandAssistance:?cmdassist
        fireAssist:?fireassist
        autoDescribe:?autodescribe
        combineMetaEscape:?altmeta
        eightBitInput:?wc_eight_bit_input
        extendedCommandMenu:?extmenu
        inventorySelectionMenus:?force_invmenu
        locationCommandMenu:?herecmd_menu
        queryMenus:?query_menu
        popupDialogs:?wc_popup_dialog
        showDamageMessages:?showdamage
        showPriceQuotes:?pricequotes
        statusUpdates:!status_updates
        messageHistoryLimit:msg_history`,
    a: `accessibleMessages:?accessiblemsg
        announceMonsterSpots:?mon_notices
        announceMonsterMovement:?mon_movement
        announceMapChanges:?glyph_updates`
};

function transferOptions(G,f,i,out,writing) {
    transferDisclosure(f.end_disclose,out.disclosurePolicy,writing);
    transferChoices(writing,choices,out,[
        [f,'vanquishedSort','vanq_sortmode'],[f,'lootLetterStyle','lootabc'],
        [f,'discoverySort','discosort','osca'],[f,'lootSort','sortloot','nlf'],
        [i,'menuInvertBehavior','menuinvertmode'],[i,'previousMessageDisplay','prevmsg_window','scfr']
    ]);
    scalars(f,out,`pickupBurden:pickup_burden:burden selectedPantheon:pantheon:pantheon
        menuStyle:menu_style:menuStyle runDisplayMode:runmode:runDisplayMode ` + optionFields.main,writing);
    scalars(i,out,optionFields.i,writing);
    scalars(G.a11y,out,optionFields.a,writing);
}

function badOption(reason) { throw Error('Invalid '+reason); }

// Existing command nodes keep their list position when C rebinds them.
function restoreBindingOrder(env,bytes,order) {
    if(!order && bytes.size<2)return;
    const nodes=[...bindingNodes(env)], visible=new Map(), directions=movementKeys(env);
    for(const node of nodes){
        const {key,cmd,userbind}=node;
        if(order ? orderedKey(directions,key,cmd) : bytes.has(key) && userbind && cmd && cmd.key!==key)
            visible.set(key,node);
    }
    for(const key of order?.stock??[]){
        const node=visible.get(key);
        if(node?.cmd?.key!==key)badOption('stock binding');
        node.userbind=1;
    }
    for(const key of order?.moved??[]){
        const node=visible.get(key), command=node?.cmd?.address;
        if(!command || !node.userbind || !movable(key))invalid('moved binding');
        const changes=env.commandBindingChanges??=new Map();
        const prior=changes.get(key)??{original:command,command,layout:env.commandBindingLayout(key)};
        changes.set(key,{...prior,moved:true});
    }
    const ordered=Array.from(order?.keys??bytes.keys(),key=>visible.get(key)).filter(Boolean);
    // A repeated node would close the native list into a cycle.
    if(order && (new Set(ordered).size!==visible.size || ordered.length!==order.keys.length))invalid('binding order');
    // Menu order is reversed. Consume from the end while relinking from the tail.
    if(!order)ordered.reverse();
    let next=0;
    for(const node of nodes.reverse()){
        const current=visible.has(node.key)?ordered.pop():node;
        current.next=next;
        next=current;
    }
    env.globals.gc.Cmd.cmdbinds=next;
}

export function writeOptions(env,saved,extensions) {
    const G=env.globals, f=G.flags, i=G.iflags;
    if(extensions?.[snap.soundOption])i.sounds=Number(extensions[snap.soundOption].enabled);
    const oldPad=i.num_pad, oldMode=i.num_pad_mode, oldRest=f.rest_on_space;
    transferOptions(G,f,i,saved,true);
    f.suppress_alert=0n;
    if(saved.suppressAlertsBefore){
        const parts=saved.suppressAlertsBefore.split('.');
        if(parts.length!==3 || parts.some(n=>!/^(?:0|[1-9][0-9]{0,2})$/.test(n) || Number(n)>255)
            || saved.suppressAlertsBefore==='0.0.0')invalidState('alert version');
        f.suppress_alert=parts.reduce((v,n,j)=>v|(BigInt(n)<<BigInt(24-j*8)),0n);
    }
    // packorder fills omitted classes at option entry. A snapshot carries the full order.
    const {inventoryClassOrder:pack,directionKeyLayout,commandBindings:bindings=[],commandAutocompletions:completions}=saved;
    const initial=classes(env,f.inv_order);
    if(pack.length!==initial.length || !initial.every(key=>pack.includes(key)))
        invalid('inventory class order');
    for(const [field,keys] of [[f.inv_order,pack],[f.pickup_types,saved.pickupClasses??[]]])
        env.memory.writeString(field.address,Uint8Array.from(keys,key=>enumIndex('objectClass',key)));
    const layout=layouts.indexOf(directionKeyLayout);
    i.num_pad=Number(layout>=0);i.num_pad_mode=layout>=0?layout:Number(directionKeyLayout===swappedVi);
    f.nopick_dropped=Number(!saved.pickupDropped);
    const call=env.invoke, {literal}=env.services;
    const bindingState=extensions?.[snap.covered];
    const order=extensions?.[snap.bindingOrder], keys=order?.keys;
    // With an explicit vi reset either Space position can occur, including in older saves.
    if(order && !bindingState && !order.stock && !order.moved
        && !(env.configuredViReset && layout<0 && !i.num_pad_mode && keys)
        && !bindings.some(bind=>bind.command!=='nothing') && !restoredLayoutOrder(keys??order.missing,directionKeyLayout))
        invalid('binding order');
    if (oldPad!==i.num_pad || oldMode!==i.num_pad_mode || oldRest!==f.rest_on_space || (env.configuredViReset && !keys))
        call('reset_commands',0);
    // One lazy scan for the whole import. Only BIND excludes internal commands.
    const commands=new Map(), table=commandTable(env);
    function lookup(name,exclude=0) {
        if(!name || name==='nothing')return;
        let entry;
        while(!(entry=commands.get(name))){
            const row=table.next().value;
            if(!row)return;
            commands.set(env.memory.readString(row.ef_txt),row);
        }
        if(!(entry.flags&exclude))return entry;
    }
    const spellings=patternSpellings(bindings,extensions,snap.bindingBytes,'command');
    if(bindings.length || bindingState || order) {
        const bytes=new Map();
        for(let index=bindings.length-1;index>=0;index--){
            const {key,command}=bindings[index], original=spellings?.get(index);
            const bytesToBind=original??encodeNativeText(command);
            // txt2key trims trailing spaces, turning an incomplete control key into a literal caret.
            const byte=/^(?:[ -~]|(?:M-)?\^[!-~]|M-[ -~]|<(?:space|enter|esc|del)>)$/.test(key)
                && (key===' '?32:key==='M- '?160:call('txt2key',literal(key)));
            const match=/^([^()]+)(?:\(([\s\S]+)\))?$/.exec(command);
            const flags=lookup(match?.[1],64)?.flags;
            const param=match?.[2] && bytesToBind.slice(match[1].length+1,-1);
            if(!byte || bytes.has(byte) || (command!=='nothing' && (flags===undefined
                    || Boolean(flags&16384)!==Boolean(param) || param?.includes('\0')
                    || (param?.length>30 && (original!==undefined || decodeNativeText(param.slice(0,30))!==match[2]))))
                || !call('bind_key',byte,literal(bytesToBind),1))badOption('command binding '+key);
            bytes.set(byte,command);
        }
        for(const key of order?.missing??[]){
            if(bytes.get(key)!=='toggle((null))')badOption('missing binding parameter');
            call('cmdbind_add',key,lookup('toggle').address,1);
        }
        if(bindingState){
            const changes=env.commandBindingChanges??=new Map();
            const address=name=>name==='nothing' ? 0 : lookup(name,64)?.address;
            if(bytes.get(178)==='nothing' && releasedMetaDigits(bindingState))changes.delete(178);
            const directions=movementKeys(env), coveredSlots=new Set(), assignments=new Map();
            for(const [kind,rows] of Object.entries(bindingState))for(const {byte,command,original,layout,swapped,moved} of rows){
                const cmd=address(command), prior=address(original);
                if(cmd===undefined || (original!==undefined && prior===undefined))badOption('saved command binding');
                if(kind==='assignments'){
                    // The option's Wait and the bindable Wait have different native addresses.
                    const stock=byte===32 && original==='wait' ? env.requireGlobal('cmd.update_rest_on_space.restonspace') : prior;
                    assignments.set(byte,{command:cmd,original:stock,layout,...moved && {moved}});
                    if(!layoutAssignment(byte) && byte!==32)badOption('saved assignment history');
                    continue;
                }
                if(kind==='backups' && emptyDirection(directions,byte) && !cmd && (!bytes.has(byte) || (byte>127 || viDirections.includes(byte) || zKeys.includes(byte)) && bytes.get(byte)==='nothing')){
                    call('cmdbind_add',byte,0,0);
                    continue;
                }
                if(kind!=='released'){
                    const target=swapped ? pairedLayoutKey(byte,layout,env.commandBindingLayout(byte)) : byte;
                    const slot=target && coveredSlot(env,target,kind==='backups');
                    if(!slot || coveredSlots.has(slot) || (byte===32 && !f.rest_on_space && kind!=='backups'))
                        badOption('covered command key');
                    coveredSlots.add(slot);
                    env.transport.storePointer(slot,cmd);
                    // An empty Space node would overwrite the restored backup on the next layout change.
                    if(byte===32 && !f.rest_on_space && !bytes.has(byte))call('bind_key',byte,literal('nothing'),0);
                    if(kind==='backups')continue;
                }else{
                    if(!cmd || ((lookup(command).flags&16384) ? bytes.has(byte) : bytes.get(byte)!==command))
                        badOption('released command binding');
                    call('cmdbind_add',byte,cmd,0);
                    // A released Y/Z backup can outlive the explicit assignment that created it.
                    if(original===undefined){
                        if(byte===32 ? f.rest_on_space : !emptyDirection(directions,byte))
                            badOption('released layout default');
                        // The same byte may still own a change hidden on its swapped partner.
                        if(!bindingState.covered?.some(c=>c.byte===byte))changes.delete(byte);
                        continue;
                    }
                }
                changes.set(byte,{command:cmd,original:prior,layout});
            }
            // A paired assignment can supersede an edit restored from a covered slot.
            for(const byte of assignments.keys())changes.delete(pairedLayoutKey(byte));
            for(const [byte,change] of assignments)changes.set(byte,change);
        }
        // A layout reset can leave an empty Space node that would capture the next rebind.
        // Without an explicit order, a saved empty Space could only have been first.
        const head=G.gc.Cmd.cmdbinds, space=boundCommand(env,32);
        if(keys && !keys.includes(32) && !f.rest_on_space && !bytes.has(32))
            call('bind_key',32,literal('nothing'),0);
        if(keys?.includes(32) && !f.rest_on_space && space===undefined)call('cmdbind_add',32,0,0);
        // A layout reset puts the empty Space slot or the option's Wait before new aliases.
        if(!keys && !bytes.has(32) && space===(f.rest_on_space?'wait':null) && head.key!==32){
            call('cmdbind_add',32,0,0);
            call('update_rest_on_space');
        }
        // An explicit list already orders aliases. Only reconstruct menu order when it is absent.
        restoreBindingOrder(env,bytes,keys && order);
    }
    // parseautocomplete accepts internal commands that bind_key excludes.
    if(completions?.length){
        const seen=new Set();
        for(const {command,enabled} of completions){
            const flags=lookup(command)?.flags;
            // AUTOCOMP_ADJ marks commands whose current setting differs from the ruleset default.
            const defaultEnabled=Boolean(flags&2)!==Boolean(flags&0x2000);
            if(flags===undefined || seen.has(command) || command==='undo' || command==='redo'
                || Boolean(enabled)===defaultEnabled)badOption('command autocomplete '+command);
            seen.add(command);
            call('parseautocomplete',literal(command),Number(!!enabled));
        }
    }
    transferRules(env,G,saved,extensions,call);
    return lookup;
}

// Import rebuilds the native lists in saved order. Export preserves pattern
// bytes by the same row index, even for repeated expressions.
function transferRules(env,G,options,extensions,call) {
    for(const [name,owner,field,type,release,key,action,actions] of [
        ['autopickupExceptions',G.ga,'apelist','struct autopickup_exception','free_autopickup_exceptions',
            snap.pickupPattern,'grab',['never pick up','always pick up']],
        ['messageRules',G.gp,'plinemsg_types','struct plinemsg_type','msgtype_free',
            snap.messagePattern,'msgtype',['show','suppress repeats','hide','stop for acknowledgement']]
    ]){
        if(call && owner[field])call(release);
        const spellings=call && patternSpellings(options[name]??[],extensions,key);
        transferList(env,call,owner,field,type,options,name,(node,entry,index)=>{
            if(!call){
                entry.pattern=savePattern(env.memory.readString(node.pattern),extensions,key,index);
                entry.action=actions[Math.abs(node[action])];
                return;
            }
            if(entry.pattern.includes('\0'))throw Error('Invalid '+name+' expression');
            const pattern=env.services.literal(spellings?.get(index)??encodeNativeText(entry.pattern));
            node.regex=call('regex_init');
            if(!call('regex_compile',pattern,env.address(node.regex)))throw Error('Invalid '+name+' expression');
            node.pattern=call('dupstr',pattern);
            node[action]=actions.indexOf(entry.action);
        });
    }
}
