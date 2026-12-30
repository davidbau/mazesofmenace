import { record } from './livesnap-codec.js';
import {
    transferList, defs, decodeNativeText, encodeNativeText, enumKey, enumIndex
} from './livesnap-state.js';

// Option names from optlist.h and their fields in struct instance_flags.
// Native bytes in the order of the version-1 disclosure choices.
const disclosures=defs.disclosurePolicy.required;
const policyKeys='-+yn#?', policies=defs.disclosurePolicy.properties.inventory.enum;
function transferDisclosure(bytes,policy,importing) {
    disclosures.forEach((key,index)=>{
        const i=importing ? policies.indexOf(policy[key]) : policyKeys.indexOf(String.fromCharCode(bytes[index]));
        if(importing)bytes[index]=policyKeys.charCodeAt(i);
        else policy[key]=policies[i];
    });
}
// func_tab.h: the command takes the text in parentheses after its name.
const CMD_PARAM=0x4000;
// global.h: size of the buffer that key2txt fills.
const QBUFSZ=128;
const code=ch=>ch.charCodeAt(0);
const ctrl=ch=>code(ch)&31;
const meta=ch=>code(ch)|128;
const space=code(' ');
const keypadDirections=[...'12346789'].map(code);
const northwestKeys=[ctrl('y'),code('Y'),code('y')];
export const zKeys=[ctrl('z'),code('Z'),code('z')];
export const yzKeys=[...northwestKeys,...zKeys];
export const layoutKeys=[...yzKeys,...keypadDirections];
// Retain empty nodes that can be reused by a later rebind or layout swap.
const emptyDirection=(directions,byte)=>byte!==space && backupKey(byte) && !directions.includes(byte);
export const viDirections=[...'bhjklnu'].flatMap(ch=>[code(ch),code(ch.toUpperCase()),ctrl(ch)]);
// Only keypad directions have Meta backups. PC Meta-0 can be moved but
// never has a direction backup, and Space has its own backup slot.
const backupKey=byte=>byte===space || viDirections.includes(byte) || yzKeys.includes(byte) || keypadDirections.includes(byte&127);
export const directionBinding=byte=>byte===meta('0') || byte!==space && backupKey(byte);
const orderedKey=(keys,key,cmd)=>cmd || key===space || emptyDirection(keys,key);
const choices=defs.gameplayFlags.properties;
const [vi,swappedVi,...layouts]=choices.directionKeyLayout.enum;

// Recall is oldest first. A pending confirmation can outlive the repeat command.
export function menuToggles(env,{commandContext,history}) {
    const entries=[...(history.messages ?? []), history.pendingMessage];
    const repeat=commandContext.repeatCommand;
    // A bare #toggle fails. Visible confirmations below already identify the option.
    const toggle=repeat?.[0]?.command==='toggle' && !/Use #optionsfull to set any option instead| option toggled /.test(history.pendingMessage?.text);
    let toggles = env.menuChanges?.(entries,history.oldestAtNextWrite,toggle), messages = env.configuredOptionMessages;
    let parsed=!!toggles?.scores, ambiguous, scoreAccepted;
    // Even an invalid score list clears the old values before parsing.
    if (parsed) {
        const flags=env.globals.flags;
        if (!flags.end_top && !flags.end_around && !flags.end_own) delete toggles.scores;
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
    const globals=env.globals, options=globals.go, flags=globals.iflags;
    return {...booleanOptions(flags,mapOptionFields),
        pendingRedraw:Boolean(options.opt_need_redraw), pendingGlyphReset:Boolean(options.opt_need_glyph_reset)};
}
export const wizardOptionFields = {
    debug_hunger:'debug_hunger', debug_mongen:'debug_mongen', debug_overwrite_stairs:'debug_overwrite_stairs',
    menu_tab_sep:'menu_tab_sep', monpolycontrol:'mon_polycontrol', montelecontrol:'mon_telecontrol',
    sanity_check:'sanity_check', travel_debug:'trav_debug', wizmgender:'wizmgender', wizweight:'wizweight'
};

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
    const pointer = at && commandAt(env, at).ef_txt;
    return pointer ? env.memory.readString(pointer) : null;
}

// Read one native node per key in list order. Empty slots and explicit
// bindings to a command's original key are hidden by the changed-key menu.
function* bindingNodes(env) {
    for (let node = env.globals.gc.Cmd.cmdbinds; node; node = node.next) yield node;
}

function boundCommand(env, byte) {
    const node = env.views.record('struct Cmd_bind', env.invoke('cmdbind_get', byte));
    if (node) return commandName(env, node.cmd);
}

// reset_commands saves walk, run and rush for each of eight directions.
function movementKeys(env) {
    const at=env.requireGlobal('cmd.reset_commands.back_dir_key');
    return env.memory.HEAPU8.subarray(at,at+24);
}

// Without layouts, return the partner for any supported key swap.
function pairedLayoutKey(byte, before, after) {
    const ascii=byte & 127;
    const swaps=mode=>before===undefined || (before===mode)!==(after===mode);
    if(yzKeys.includes(ascii) && swaps('vi swapped y/z'))return byte+(zKeys.includes(ascii)?-1:1);
    if(!swaps('phone digit'))return 0;
    const digit=String.fromCharCode(ascii);
    return '123'.includes(digit) ? byte+6 : '789'.includes(digit) ? byte-6 : 0;
}

// Keypad run and rush share a byte. On release, the first backup determines
// whether the second empty backup removes a node or inserts an empty one.
export function coveredSlot(env, byte, allowShared=false) {
    if (byte === space) return env.requireGlobal('cmd.update_rest_on_space.unrestonspace');
    const keys = movementKeys(env), slot = keys.indexOf(byte);
    return slot < 0 || !allowShared && keys.lastIndexOf(byte)!==slot ? 0 : env.requireGlobal('cmd.reset_commands.back_dir_cmd') + 8 * slot;
}

function classes(env,field) {
    return Array.from(env.memory.readString(field.address),ch=>enumKey('objectClass',ch.charCodeAt(0)));
}

export function readOptions(env) {
    const globals=env.globals, flags=globals.flags, iflags=globals.iflags;
    const out={suppressAlertsBefore:flags.suppress_alert?
        [24n,16n,8n].map(shift=>String(flags.suppress_alert>>shift&255n)).join('.'):'',
        inventoryClassOrder:classes(env,flags.inv_order),disclosurePolicy:{}};
    transferOptions(globals,flags,iflags,out,false);
    if(iflags.num_pad)out.directionKeyLayout=layouts[iflags.num_pad_mode&3];
    else if(iflags.num_pad_mode&1)out.directionKeyLayout=swappedVi;
    if(!flags.nopick_dropped)out.pickupDropped=true;
    if(flags.pickup_types[0])out.pickupClasses=classes(env,flags.pickup_types);
    transferRules(env,globals,out);
    const {alternateCommandBindings:alternates,commandBindingChanges:edits,commandBindingLayout:layoutFor}=env;
    if(alternates?.size || edits?.size || env.invoke('count_bind_keys'))env.transport.scoped(()=>{
        const buf=env.transport.stackAlloc(QBUFSZ);
        const {pointer}=env.transport;
        const nameOf=cmd=>cmd ? commandName(env,cmd) : 'nothing';
        // Keep the first visible command for each byte in native traversal order.
        const bindings=new Map();
        const active=new Map(), present=new Uint8Array(256);
        const directions=movementKeys(env), inactive=iflags.num_pad ? viDirections : keypadDirections;
        // Keep parameters intact, including embedded newlines. The native menu
        // prints a missing parameter as "(null)" but a later command still needs null.
        const text=(cmd,param)=>nameOf(cmd)+(param===undefined?'':'('+(param??'(null)')+')');
        for(const {key:byte,cmd,userbind,param} of bindingNodes(env)){
            present[byte]=1;
            if(!orderedKey(directions,byte,cmd))continue;
            if(!cmd && (byte===space || byte>127))continue;
            const command=cmd?.address??0, alias=cmd && cmd.key!==byte;
            const assigned=userbind && command;
            const argument=cmd?.flags&CMD_PARAM ? param ? env.memory.readString(param) : null : undefined;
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
        if(tracked.get(space)?.command)tracked.delete(space);
        const coveredKeys=new Set();
        for(const [byte,change] of tracked){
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
                && (change.command || byte===space || alternates?.has(coveredByte)
                    || (iflags.num_pad && change.original && keypadDirections.includes(byte))
                    || (!iflags.num_pad && change.original && (paired || viDirections.includes(byte) && change.layout==='keypad'
                        && node.command!==change.original)))
                && (node.command!==change.command || change.layout!==layout)
                && (byte!==space || flags.rest_on_space))
                coveredKeys.add(coveredByte);
        }
        // Rebinding a movement key changes its visible command, leaving its backup intact.
        const nonDefault=(byte,cmd)=>{
            const alternate=alternates?.get(byte);
            return alternate ? cmd!==alternate : cmd && commandAt(env,cmd).key!==byte;
        };
        for(const byte of [space,...inactive]){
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
                if(zKeys.includes(byte) || alternates?.has(byte) || byte===space && flags.rest_on_space
                    || directions.includes(byte) || byte===meta('0') && iflags.num_pad && (iflags.num_pad_mode&1))
                    bindings.set(byte,'nothing');
                continue;
            }
            // Switching layouts can restore a command with its userbind flag cleared.
            if(assigned ? zKeys.includes(byte) && layoutFor(byte)==='vi'
                : cmd!==change.command || coveredKeys.has(byte))continue;
            if(cmd===change.original && !(change.moved && !assigned && cmd!==alternates?.get(byte)
                && inactive.includes(byte) && change.layout===(iflags.num_pad?'keypad':'vi')))continue;
            if(argument!==null)bindings.set(byte,text(cmd,argument));
        }
        if(bindings.size)out.commandBindings=Array.from(bindings,([byte,text])=>({
            key:env.memory.readString(Number(env.invoke('key2txt',byte,buf))),
            command:decodeNativeText(text)
        }));
    });
    for(const command of autocompletions(env))
        (out.commandAutocompletions??=[]).push(command.startsWith('!') ? {command:command.slice(1)} : {command,enabled:true});
    return out;
}

// Choices use schema order unless the native option stores a byte or a sparse code.
export function transferChoices(importing,properties,row,fields) {
    for(const [owner,key,field,encoding] of fields) {
        const codes=typeof encoding==='string' ? Array.from(encoding,ch=>ch.charCodeAt(0)) : encoding;
        const spec=properties[key], values=spec.enum??defs['enum_'+key].enum;
        if(importing) {
            const index=values.indexOf(row[key]??spec.default);
            owner[field]=codes?.[index]??index;
        } else {
            const raw=owner[field], index=codes ? codes.indexOf(raw) : field==='lootabc' ? Number(!!raw) : raw;
            if(values[index]!==spec.default)row[key]=values[index];
        }
    }
}

// main is struct flag, i is struct instance_flags, a is accessibility. pickupDropped is inverted.
const optionFields = {
    main: {numbers: {pileLimit:'pile_limit', scoreListTop:'end_top', scoreListAround:'end_around'},
        int64: {paranoidConfirmations:'paranoia_bits', versionComponents:'versinfo',
            autoUnlockActions:'autounlock'},
        flags: {acoustics:'acoustics', autoDig:'autodig', autoQuiver:'autoquiver', autoOpen:'autoopen',
            beginner:'beginner', mailEnabled:'biff', bonesEnabled:'bones', confirmTameAttack:'confirm',
            debugMode:'debug', exploreMode:'explore', helpEnabled:'help', tipsEnabled:'tips',
            tutorialEnabled:'tutorial', ignoreInterrupts:'ignintr', insuranceCheckpoint:'ins_chkpt',
            constantInventoryLetters:'invlet_constant', mentionDecor:'mention_decor',
            mentionWalls:'mention_walls', timedDelay:'nap', pickup:'pickup', pickupStolen:'pickup_stolen',
            pickupThrown:'pickup_thrown', pushOldWeapon:'pushweapon', quickFarsight:'quick_farsight',
            restOnSpace:'rest_on_space', safePet:'safe_dog', safeWait:'safe_wait', armorStatus:'armorstatus',
            darkRoom:'dark_room', goldUsesUnknownClass:'goldX', implicitUncursed:'implicit_uncursed',
            litCorridor:'lit_corridor', showOwnScores:'end_own', showExperience:'showexp',
            showScore:'showscore', showVersion:'showvers', silentBell:'silent', sortInventory:'sortpack',
            sparkleEffects:'sparkle', standoutMore:'standout', terrainStatus:'terrainstatus',
            showTime:'time', tombstone:'tombstone', verboseCombat:'verbose', weaponStatus:'weaponstatus',
            showHeroAsRace:'showrace', travelCommandEnabled:'travelcmd', fruitCreated:'made_fruit'},
        choices: {pickupBurden:['pickup_burden', 'burden'], selectedPantheon:['pantheon', 'pantheon'],
            menuStyle:['menu_style', 'menuStyle'], runDisplayMode:['runmode', 'runDisplayMode']}},
    i: {numbers: {messageHistoryLimit:'msg_history'},
        flags: {commandAssistance:'cmdassist', fireAssist:'fireassist', autoDescribe:'autodescribe',
            combineMetaEscape:'altmeta', eightBitInput:'wc_eight_bit_input', extendedCommandMenu:'extmenu',
            inventorySelectionMenus:'force_invmenu', locationCommandMenu:'herecmd_menu',
            queryMenus:'query_menu', popupDialogs:'wc_popup_dialog', showDamageMessages:'showdamage',
            showPriceQuotes:'pricequotes'},
        trueFlags: {statusUpdates:'status_updates'}},
    a: {flags: {accessibleMessages:'accessiblemsg', announceMonsterSpots:'mon_notices',
            announceMonsterMovement:'mon_movement', announceMapChanges:'glyph_updates'}}
};

function transferOptions(globals,flags,iflags,out,importing) {
    transferDisclosure(flags.end_disclose,out.disclosurePolicy,importing);
    transferChoices(importing,choices,out,[
        [flags,'vanquishedSort','vanq_sortmode'],[flags,'lootLetterStyle','lootabc'],
        [flags,'discoverySort','discosort','osca'],[flags,'lootSort','sortloot','nlf'],
        [iflags,'menuInvertBehavior','menuinvertmode'],[iflags,'previousMessageDisplay','prevmsg_window','scfr']
    ]);
    record(flags,out,optionFields.main,importing);
    record(iflags,out,optionFields.i,importing);
    record(globals.a11y,out,optionFields.a,importing);
}


// Existing command nodes keep their list position when C rebinds them.
function restoreBindingOrder(env,bytes) {
    if(bytes.size<2)return;
    const nodes=[...bindingNodes(env)], visible=new Map();
    for(const node of nodes){
        const {key,cmd,userbind}=node;
        if(bytes.has(key) && userbind && cmd && cmd.key!==key)visible.set(key,node);
    }
    // Menu order is reversed. Consume from the end while relinking from the tail.
    const ordered=Array.from(bytes.keys(),key=>visible.get(key)).filter(Boolean).reverse();
    let next=0;
    for(const node of nodes.reverse()){
        const current=visible.has(node.key)?ordered.pop():node;
        current.next=next;
        next=current;
    }
    env.globals.gc.Cmd.cmdbinds=next;
}

export function writeOptions(env,saved) {
    const globals=env.globals, flags=globals.flags, iflags=globals.iflags;
    const oldPad=iflags.num_pad, oldMode=iflags.num_pad_mode, oldRest=flags.rest_on_space;
    transferOptions(globals,flags,iflags,saved,true);
    flags.suppress_alert=0n;
    if(saved.suppressAlertsBefore){
        const parts=saved.suppressAlertsBefore.split('.');
        flags.suppress_alert=parts.reduce((mask,part,j)=>mask|(BigInt(part)<<BigInt(24-j*8)),0n);
    }
    // packorder fills omitted classes at option entry. A snapshot carries the full order.
    const {inventoryClassOrder:pack,directionKeyLayout,commandBindings:bindings=[],commandAutocompletions:completions}=saved;
    for(const [field,keys] of [[flags.inv_order,pack],[flags.pickup_types,saved.pickupClasses??[]]])
        env.memory.writeString(field.address,Uint8Array.from(keys,key=>enumIndex('objectClass',key)));
    const layout=layouts.indexOf(directionKeyLayout);
    iflags.num_pad=Number(layout>=0);iflags.num_pad_mode=layout>=0?layout:Number(directionKeyLayout===swappedVi);
    flags.nopick_dropped=Number(!saved.pickupDropped);
    const call=env.invoke, {literal}=env.services;
    if (oldPad!==iflags.num_pad || oldMode!==iflags.num_pad_mode || oldRest!==flags.rest_on_space || env.configuredViReset)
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
    if(bindings.length) {
        const bytes=new Map();
        for(let index=bindings.length-1;index>=0;index--){
            const {key,command}=bindings[index];
            // txt2key trims trailing spaces, so Space and Meta-Space are spelled out.
            const byte=key===' ' ? space : key==='M- ' ? meta(' ') : call('txt2key',literal(key));
            call('bind_key',byte,literal(encodeNativeText(command)),1);
            bytes.set(byte,command);
        }
        // A layout reset puts the empty Space slot or the option's Wait before new aliases.
        const head=globals.gc.Cmd.cmdbinds, spaceCommand=boundCommand(env,space);
        if(!bytes.has(space) && spaceCommand===(flags.rest_on_space?'wait':null) && head.key!==space){
            call('cmdbind_add',space,0,0);
            call('update_rest_on_space');
        }
        restoreBindingOrder(env,bytes);
    }
    // parseautocomplete accepts internal commands that bind_key excludes.
    for(const {command,enabled} of completions??[])
        call('parseautocomplete',literal(command),Number(!!enabled));
    transferRules(env,globals,saved,call);
    return lookup;
}

// Import rebuilds the native lists in saved order.
function transferRules(env,globals,options,call) {
    for(const [name,owner,field,type,release,action,actions] of [
        ['autopickupExceptions',globals.ga,'apelist','struct autopickup_exception','free_autopickup_exceptions','grab',['never pick up','always pick up']],
        ['messageRules',globals.gp,'plinemsg_types','struct plinemsg_type','msgtype_free','msgtype',
            ['show','suppress repeats','hide','stop for acknowledgement']]
    ]){
        if(call && owner[field])call(release);
        transferList(env,call,owner,field,type,options,name,(node,entry)=>{
            if(!call){
                entry.pattern=decodeNativeText(env.memory.readString(node.pattern));
                entry.action=actions[Math.abs(node[action])];
                return;
            }
            const pattern=env.services.literal(encodeNativeText(entry.pattern));
            node.regex=call('regex_init');
            if(!call('regex_compile',pattern,env.address(node.regex)))throw Error('Invalid '+name+' expression');
            node.pattern=call('dupstr',pattern);
            node[action]=actions.indexOf(entry.action);
        });
    }
}
