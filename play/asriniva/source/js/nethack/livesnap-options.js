import cmdAbi from './command-abi.json' with {type:'json'};
import { createNativeRecordViews } from './native/record-views.js';
import { decodeNativeText, encodeNativeText, enumKey, enumIndex, enums, gameGlobals } from './livesnap-state.js';

// Option names from optlist.h and their fields in struct instance_flags.
export const wizardOptionsExtension = 'org.nethack.wizard-options';
export const configOptionsExtension = 'org.nethack.config-options';
export const crashOptionsExtension = 'org.nethack.crash-options';
export const ttyOptionsExtension = 'org.nethack.tty-options';
export const mapOptionsExtension = 'org.nethack.map-options';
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

export function readMapOptionState(env) {
    const G=gameGlobals(env), options=G('go');
    return {backgroundColors:Boolean(G('iflags','struct instance_flags').bgcolors),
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
            return str?env.memory.readString(Number(str)).trimEnd().split('\n'):[];
        } finally {env.resolve('strbuf_empty')(at);}
    });
}

export function mayStartLevelTravel(env, byte, includeExtended = true) {
    const fields = cmdAbi.records.Cmd_bind.fields, view = env.memory.view;
    const pointer = at => Number(view.getBigUint64(at, true));
    for (let at = Number(gameGlobals(env)('gc').Cmd.cmdbinds); at; at = pointer(at + fields.next.offset)) {
        if (view.getUint8(at + fields.key.offset) !== byte) continue;
        const command = pointer(at + fields.cmd.offset);
        if (!command) return false;
        const name = env.memory.readString(pointer(command + cmdAbi.records.ext_func_tab.fields.ef_txt.offset));
        return (includeExtended && name === '#') || name === 'up' || name === 'down' || name === 'wizlevelport';
    }
    return false;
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
    env.commandBindingChanges = new Map(saved.changes.map(([key, {original, command, layout}]) =>
        [key, {original: relocate(original), command: relocate(command), layout}]));
}

export function readOptions(env) {
    const G=gameGlobals(env), f=G('flags','struct flag'), i=G('iflags','struct instance_flags');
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
    const policy={'n':'prompt no','y':'prompt yes','?':'prompt choose order','+':'always','-':'never','#':'always choose order'};
    ['inventory','attributes','vanquished','genocided','conduct','overview'].forEach((key,n)=>{
        out.disclosurePolicy[key]=policy[String.fromCharCode(f.end_disclose[n])];
    });
    optionBits(G,f,i,out,false);
    const layouts=['numeric keypad','numeric keypad with pc compatibility','phone keypad','phone keypad with pc compatibility'];
    if(i.num_pad)out.directionKeyLayout=layouts[i.num_pad_mode&3];
    else if(i.num_pad_mode&1)out.directionKeyLayout='vi with y-z swap';
    if(i.menuinvertmode!==1)out.menuInvertBehavior=['toggle every row','skip protected rows when selecting','never toggle protected rows'][i.menuinvertmode];
    if(i.prevmsg_window!==115)out.previousMessageDisplay={99:'combination',102:'full history',114:'reversed history'}[i.prevmsg_window];
    if(!f.nopick_dropped)out.pickupDropped=true;
    if(!i.status_updates)out.statusUpdates=false;
    if(i.altmeta)out.combineMetaEscape=true;
    if(f.pickup_types[0])out.pickupClasses=classes(f.pickup_types);
    for(let rule=G('ga').apelist;rule;rule=rule.next)
        (out.autopickupExceptions??=[]).push({pattern:decodeNativeText(env.memory.readString(rule.pattern)),action:rule.grab?'always pick up':'never pick up'});
    for(let rule=G('gp').plinemsg_types;rule;rule=rule.next)
        (out.messageRules??=[]).push({pattern:decodeNativeText(env.memory.readString(rule.pattern)),action:messageActions[Math.abs(rule.msgtype)]});
    for(const line of optionLines(env,'count_bind_keys','get_changed_key_binds')){
        const match=/^BIND=(.+?):([^:(]+(?:\(.*\))?)$/.exec(line);
        if(!match)throw Error('Unrepresentable command binding '+line);
        (out.commandBindings??=[]).push({key:match[1],command:decodeNativeText(match[2])});
    }
    if(env.alternateCommandBindings?.size || env.commandBindingChanges?.size)env.transport.scoped(()=>{
        const buf=env.transport.stackAlloc(128), fields=cmdAbi.records.Cmd_bind.fields;
        const commandFields=cmdAbi.records.ext_func_tab.fields, view=env.memory.view;
        const pointer=at=>Number(view.getBigUint64(at,true));
        const active=new Map();
        for(let at=Number(G('gc').Cmd.cmdbinds);at;at=pointer(at+fields.next.offset))
            if(pointer(at+fields.cmd.offset))active.set(view.getUint8(at+fields.key.offset),at);
        const tracked=new Map(env.commandBindingChanges);
        // A fresh keypad or swapped layout leaves the three vi northwest keys unbound.
        // A previous y/z swap can leave the z commands on those keys instead.
        if(i.num_pad || (i.num_pad_mode&1))for(const byte of [25,89,121]){
            const at=active.get(byte);
            if(at)tracked.set(byte,{command:pointer(at+fields.cmd.offset),layout:env.commandBindingLayout(byte)});
        }
        for(const [byte,original] of env.alternateCommandBindings??[])
            if(!active.has(byte) && !tracked.has(byte))tracked.set(byte,{original});
        for(const [byte,change] of [...tracked].sort(([a],[b])=>a-b)){
            const at=active.get(byte), cmd=at && pointer(at+fields.cmd.offset);
            let command='nothing';
            if(cmd){
                const explicit=view.getUint8(at+fields.userbind.offset);
                // Restoring a covered key clears its native userbind flag.
                if(cmd===change.original || (explicit ? view.getUint8(cmd+commandFields.key.offset)!==byte
                    : cmd!==change.command || env.commandBindingLayout(byte)!==change.layout))continue;
                command=env.memory.readString(pointer(cmd+commandFields.ef_txt.offset));
                const param=pointer(at+fields.param.offset);
                if(!param && (view.getUint32(cmd+commandFields.flags.offset,true)&16384))
                    throw Error('Unrepresentable command binding: '+command+' has lost its parameter');
                if(param)command+='('+decodeNativeText(env.memory.readString(param))+')';
            } else if(!change.original)continue;
            const key=env.memory.readString(Number(env.resolve('key2txt')(byte,buf)));
            if(!out.commandBindings?.some(binding=>binding.key===key))
                (out.commandBindings??=[]).push({key,command});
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

export function writeOptions(env,saved) {
    const G=gameGlobals(env), f=G('flags','struct flag'), i=G('iflags','struct instance_flags');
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
    const policy={'prompt no':'n','prompt yes':'y','prompt choose order':'?','always':'+','never':'-','always choose order':'#'};
    ['inventory','attributes','vanquished','genocided','conduct','overview'].forEach((key,n)=>{
        f.end_disclose[n]=policy[saved.disclosurePolicy[key]].charCodeAt(0);
    });
    const layouts=['numeric keypad','numeric keypad with pc compatibility','phone keypad','phone keypad with pc compatibility'];
    const layout=layouts.indexOf(saved.directionKeyLayout);
    i.num_pad=Number(layout>=0);i.num_pad_mode=layout>=0?layout:Number(saved.directionKeyLayout==='vi with y-z swap');
    i.menuinvertmode=['toggle every row','skip protected rows when selecting','never toggle protected rows'].indexOf(saved.menuInvertBehavior??'skip protected rows when selecting');
    i.prevmsg_window=({'single message':'s','combination':'c','full history':'f','reversed history':'r'}[saved.previousMessageDisplay??'single message']).charCodeAt(0);
    f.nopick_dropped=Number(!saved.pickupDropped);i.status_updates=Number(saved.statusUpdates!==false);
    if('altmeta' in i)i.altmeta=Number(!!saved.combineMetaEscape);
    const call=(name,...args)=>env.resolve(name)(...args);
    if (oldPad!==i.num_pad || oldMode!==i.num_pad_mode || oldRest!==f.rest_on_space) call('reset_commands',0);
    if(saved.commandBindings?.length || saved.commandAutocompletions?.length) {
        const commands=new Map(), bytes=new Set(), completions=new Set();
        const {fields,size}=cmdAbi.records.ext_func_tab, view=env.memory.view;
        for(let at=env.requireGlobal('extcmdlist');;at+=size){
            const name=Number(view.getBigUint64(at+fields.ef_txt.offset,true));
            if(!name)break;
            const flags=view.getUint32(at+fields.flags.offset,true);
            if(!(flags&64))commands.set(env.memory.readString(name),flags);
        }
        for(const {key,command} of (saved.commandBindings??[]).toReversed()){
            const byte=key===' '?32:key==='M- '?160:call('txt2key',env.services.literal(key));
            const match=/^([^()]+)(?:\(([\s\S]+)\))?$/.exec(command);
            const flags=match?commands.get(match[1]):undefined;
            const param=match?.[2] && encodeNativeText(match[2]);
            if(!/^(?:[ -~]|(?:M-)?\^[ -~]|M-[ -~]|<(?:space|enter|esc|del)>)$/.test(key)
                || !byte || bytes.has(byte) || (command!=='nothing' && (flags===undefined
                    || Boolean(flags&16384)!==Boolean(param) || param?.includes('\0')
                    || (param?.length>30 && decodeNativeText(param.slice(0,30))!==match[2])))
                || !call('bind_key',byte,env.services.literal(encodeNativeText(command)),1))throw Error('Invalid command binding '+key);
            bytes.add(byte);
        }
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
        for(const entry of (saved[name]??[]).toReversed()){
            if(entry.pattern.includes('\0'))throw Error('Invalid '+name+' expression');
            const node=V.record(type,env.memory.calloc(1,env.ctypes.size(type)));
            const pattern=env.services.literal(encodeNativeText(entry.pattern));
            node.regex=call('regex_init');
            if(!call('regex_compile',pattern,env.address(node.regex)))throw Error('Invalid '+name+' expression');
            node.pattern=call('dupstr',pattern);
            if(name==='autopickupExceptions')node.grab=Number(entry.action==='always pick up');
            else node.msgtype=messageActions.indexOf(entry.action);
            node.next=owner[field];owner[field]=node;
        }
    }
}
