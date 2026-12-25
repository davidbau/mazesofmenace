import { defsyms } from '../ported/drawing.js';
import { nativeStateFor, messageTimers } from './native/state-bridge.js';
import { record } from './livesnap-codec.js';
import {
    tty, writeCString, snap, defs, enumMask, maskKeys, decodeNativeText, encodeNativeText
} from './livesnap-state.js';
import { readWishHistory, writeWishHistory } from './zap.js';
import layouts from '../wasm/tu-layouts.json' with {type:'json'};
import { optionLines, conditionRows, transferChoices } from './livesnap-options.js';
import { attrs, colors, transferMenuOptions } from './livesnap-menu-options.js';
import { transferSymbolOptions } from './livesnap-symbol-options.js';
import { glyphRecord, glyphNumber } from './livesnap-glyph.js';
import { DEC_TO_UNICODE } from '../dec-graphics.js';

const {botl,wintty,pager}=layouts;
// add_cmap_descr shortens liquid names and distinguishes pools from water walls.
const liquids=new Map([['pool',pager.S_pool],['pool of water',pager.S_pool],['lava',pager.S_lava],
    ['wall of water',pager.S_water],['limitless water',pager.S_water]]);
const decBytes=new Map(Object.entries(DEC_TO_UNICODE).map(([byte,glyph])=>[glyph,byte]));
const decRuns=new RegExp('(['+[...decBytes.keys()].join('')+']+)','u');
// The schema defaults color, inverse, custom colors and symbols, and menu overlay to true.
const displayFlags={flags: {hitPointBar:'wc2_hitpointbar', persistentInventory:'perm_invent', useMenuColor:'use_menu_color',
        topScoresWindow:'toptenwin'},
    trueFlags: {useColor:'wc_color', useInverse:'wc_inverse', customColors:'customcolors',
        customSymbols:'customsymbols', menuOverlay:'menu_overlay'}};
const mapFlags={flags: {highlightPets:'wc_hilite_pet', highlightObjectPiles:'hilite_pile',
        useLocationMenus:'getloc_usemenu', skipSimilarTerrain:'getloc_moveskip'}};
const displayProperties=defs.displayOptionsPresentation.properties;
const mapProperties=defs.mapWindowPresentation.properties;
const warningDefaults=displayProperties.warningCodePoints.default;
const attrCodes=displayProperties.menuHeadingAttribute.enum.map(name=>attrs.indexOf(name));
const colorCodes=displayProperties.menuHeadingColor.enum.map(name=>colors.indexOf(name));
const ambiguousText=/^(?:weapon|armor|terrain|dungeon-level|version)\/(?:always|changed|up|down|[^/]*\/.*)\/[^/]+$/i;
function transferStatusOptions(env, display, importing, extensions) {
    const {gb,gc}=env.globals;
    // The v1 schema lists the 30 condtests entries in native order.
    const names=displayProperties.statusConditions.items.enum, enabled=[];
    for(const [index,row] of conditionRows(env,botl).entries()){
        const key=names[index];
        if(importing){
            const chosen=display.statusConditions?display.statusConditions.includes(key):!!row.opt;
            if(chosen!==!!row.enabled){
                const choice=env.ctypes.locate('struct condtests_t',row.address,'choice').at;
                env.invoke('condopt', index,choice,Number(!chosen));
            }
        }else{
            if(row.enabled)enabled.push(key);
            if(!!row.enabled!==!!row.opt)display.statusConditions=enabled;
        }
    }
    if(importing){
        env.invoke('clear_status_hilites');
        for(let index=0;index<gc.cond_hilites.length;index++)gc.cond_hilites[index]=0n;
        const rules=display.statusHighlightRules??[];
        const literals=extensions?.[snap.statusLiterals]?.indices;
        for(const [index,rule] of rules.entries()){
            // The writer coalesces conditions, but botl.c splitsubfields accepts only 15 at once.
            const text=encodeNativeText(rule);
            const group=/^condition\/([^/]+)\/([^/]+)$/.exec(text);
            const parts=group ? group[1].split('+').map(key=>'condition/'+key+'/'+group[2]) : [text];
            for(const part of parts)
                env.invoke('parse_status_hl1', env.services.literal(part),literals?.includes(index)?3:2);
        }
    }else{
        // Match status_hilite_linestr_gather order. Grouped conditions follow all field rules.
        const rules=optionLines(env,'count_status_hilites','all_options_statushilites','OPTIONS=hilite_status: ')
            .map(decodeNativeText);
        if(rules.length)display.statusHighlightRules=rules;
        if(rules.some(rule=>ambiguousText.test(rule))){
            let index=0;
            for(const field of gb.blstats[0])
                for(let rule=field.thresholds;rule;rule=rule.next,index++)
                    if(rule.behavior===botl.BL_TH_TEXTMATCH && ambiguousText.test(rules[index]))
                        (extensions[snap.statusLiterals]??={indices:[]}).indices.push(index);
        }
    }
}

const messageWindowOf=ttyState=>ttyState.windowAt(ttyState.WIN_MESSAGE);
const rowText=row=>row.map(cell=>cell.ch).join('').replace(/ +$/,'');

const clipBounds = ['clipx','clipy','clipxmax','clipymax'];
export function initialThreeLineClip(heroY) {
    const clipy=Number(heroY>=19);
    return {clipx:0,clipy,clipxmax:80,clipymax:clipy+20};
}

const overlapOffset=21*80*4;

// Empty cells and plain spaces with a default foreground leave no visible mark.
function blankCell(ch,fg,attr) {
    return (!ch || ch===32) && (!fg || fg===7) && !attr;
}

// A menu edit can leave a matching rule pending until the next field update.
// A redraw can also select a different percentage rule after a temporary one.
function highlightRules(field) {
    const rules=[];
    for (let rule=field.thresholds;rule;rule=rule.next) rules.push(rule);
    return rules;
}

function retainSelection(rules,rule) {
    return rule?.behavior===botl.BL_TH_UPDOWN
        || (!rule || rules.length>1) && rules.some(other=>other.behavior!==botl.BL_TH_UPDOWN);
}

function captureStatusHighlights(gb,extensions) {
    const fields=[];
    for (let index=0;index<botl.MAXBLSTATS;index++) {
        const field=gb.blstats[0][index], rule=field.hilite_rule;
        const rules=highlightRules(field);
        // Equal colors and comparisons can refer to different thresholds.
        if (retainSelection(rules,rule))
            fields.push({index,selected:rules.findIndex(candidate=>candidate.address===rule?.address),time:String(field.time),changed:field.chg});
    }
    if (fields.length) extensions[snap.statusHighlights]={moves:fields.some(entry=>entry.time!=='0') ? String(gb.bl_hilite_moves) : '0',fields};
}

function restoreStatusHighlights(env,globals,saved) {
    const gb=globals.gb, current=gb.blstats[globals.gn.now_or_before_idx], update=env.resolve('tty_status_update');
    gb.bl_hilite_moves=BigInt(saved.moves);
    for (const {index,selected,relation,color,time,changed,behavior=botl.BL_TH_UPDOWN} of saved.fields) {
        const rules=highlightRules(gb.blstats[0][index]);
        // Older snapshots identified the first match by its visible properties.
        const rule=selected===undefined
            ? rules.find(candidate=>candidate.behavior===behavior && candidate.rel===relation && candidate.coloridx===color)
            : Number.isInteger(selected) && rules[selected];
        for (const bank of [0,1]) {
            const field=gb.blstats[bank][index];
            field.hilite_rule=rule||0;
            field.time=BigInt(time);
            field.chg=changed;
        }
        const field=current[index];
        if (!globals.gv.valset[index]) env.invoke('anything_to_s', field.val,field.a.address,field.anytype);
        update(index,field.val,0,field.percent_value,rule?.coloridx??botl.NO_COLOR,0);
    }
    update(botl.BL_FLUSH,0,0,0,0,0);
}

// allmain copies the byte-limited plname into the greeting and first log entry.
function historySpelling(env,globals,text,line) {
    const bytes=encodeNativeText(text);
    if(!text.includes('\uFFFD'))return bytes;
    // Farlook prefixes its description with a single tty byte and eight spaces.
    if(text.startsWith('\uFFFD        ')){
        const shown=line?.slice(1)===text.slice(1) ? decBytes.get(line[0]) : undefined;
        let symbol=shown && (shown.charCodeAt(0)|128);
        if(!symbol){
            // pager.c lists the monster interior first when a map glyph doubles as a swallow symbol.
            const body=text.slice(9), terrain=body.replace(/^the interior of a monster or /,'');
            const first=terrain.split(/ or | \(|\n/,1)[0].replace(/^(?:an?|the) /,'');
            const symbols=globals.gs.showsyms, liquid=liquids.get(first);
            const interior=body!==terrain && Array.from(symbols).slice(pager.S_sw_tl,pager.S_sw_br+1);
            for(const [i,row] of defsyms.entries())if(first && (i===liquid || first===row.explanation)){
                const ch=symbols[i];
                if(interior && !interior.includes(ch))continue;
                if(symbol!=null && symbol!==ch)return bytes;
                symbol=ch;
            }
        }
        if(symbol>=128 && symbol<=255)return String.fromCharCode(symbol)+encodeNativeText(text.slice(1));
    }
    const raw=env.memory.readString(globals.svp.plname.address), name=decodeNativeText(raw);
    if(name.endsWith('\uFFFD') && (text.includes(' '+name+', welcome to NetHack!')
        || (text.startsWith(name+' the ') && text.endsWith(' entered the dungeon'))))
        return bytes.replace(encodeNativeText(name),()=>raw);
    return bytes;
}

// The recall cursor, ring position, pager and Lua flags need their own restore logic.
const historyFields={
    gs: {flags: {simpleOptionsHelpEnabled:'simple_options_help'}},
    gw: {numbers: {warningArtifactVisibleMonsterCount:'warn_obj_cnt'}},
    ga: {numbers: {autoSelectHintWithoutConfirmationCount:'A_first_hint',
            autoSelectHintWithConfirmationCount:'A_second_hint'}},
    weapon: {int64: {returningWeaponMessageCooldownMove:'do_not_annoy'}},
    siege: {int64: {elementalSiegeMessageCooldownMove:'value'}},
    cannibal: {int64: {lastCannibalismCheckMove:'value'}}
};
function transferHistoryFields(env,globals,history,importing,turn) {
    transferChoices(importing,defs.historyState.properties,history,[
        [globals.iflags,'lastMessageKind','last_msg'],
        [env.enableUhitm().context,'nextCleaverSweepDirection','cleave_clockwise',[1,0]],
        [turn,'pendingDelayedShapeChange','mvl_change']
    ]);
    const timers=messageTimers(env);
    for(const [key,mapping] of Object.entries(historyFields))
        record(timers[key]??globals[key],history,mapping,importing,key!=='gs');
    record(globals.iflags,history,{choices: {lastMentionedDecor:['prev_decor', 'terrain']}},importing,true);
}

export function readHistory(env, turn = {mvl_change:0}) {
    const globals=env.globals, owner=nativeStateFor(env), ttyState=tty(env), window=messageWindowOf(ttyState);
    const moves=owner.toplHistory.moves, capacity=Number(window.rows), cursor=Number(window.maxrow);
    const messages=[], data=Number(window.data);
    let oldest;
    for(let i=0;i<capacity;i++) {
        const slot=(cursor+i)%capacity, addr=env.transport.pointer(data+8*slot);
        if(!addr) continue;
        const move=moves[slot], text=decodeNativeText(env.memory.readString(addr));
        oldest??=slot;
        messages.push({text,...move!=null&&{move}});
    }
    const out={messages,gameLog:owner.chronicle.map((entry,i)=>({
        move:String(entry.turn),text:decodeNativeText(entry.text),
        ...(entry.flags && {attributes:maskKeys('gameLogAttribute',Number(entry.flags))})
    }))};
    const wishes=readWishHistory(env);
    if(wishes.length)out.wishHistory=wishes.map(decodeNativeText);
    transferHistoryFields(env,globals,out,false,turn);
    if(env.memory.HEAPU8[globals.gl.lua_ver.address])out.versionInformationInitialized=true;
    if(env.memory.HEAPU8[env.requireGlobal('pager.whatDoesIntroShown')])out.whatDoesIntroShown=true;
    if(oldest===cursor)out.oldestAtNextWrite=true;
    const recall=Number(window.maxcol), offset=recall<0 ? -recall : (cursor-recall+capacity)%capacity;
    if(offset)out.messageRecallOffset=Math.min(offset,messages.length);
    const text=env.memory.readString(globals.gt.toplines.address), {pending}=owner.toplHistory;
    if(text)out.pendingMessage={text:decodeNativeText(text),...pending?.move!=null&&{move:pending.move}};
    else if(pending?.text==='')out.pendingMessage=pending;
    const prev=env.memory.readString(globals.gp.prevmsg.address);
    if(prev)out.repeatSuppressionMessage=decodeNativeText(prev);
    if(globals.gl.last_hider)out.lastHidingMonster='monster:'+globals.gl.last_hider;
    return out;
}

function captureMapTty(env, globals, display, window, firstGlyph, stride) {
    const ttyState=tty(env);
    let viewport=ttyState.clipping ? Object.fromEntries(clipBounds.map(name=>[name,ttyState[name]])) : undefined;
    const cells=[];
    const utf8=globals.gs.symset[globals.gc.currentgraphics].handling===wintty.H_UTF8 &&
        (globals.tty_procs.wincap2 & BigInt(wintty.WC2_U_UTF8STR));
    {
        const flags=globals.iflags;
        const petAttr=flags.wc_hilite_pet ? ([0,2,0,0,4,0,0,1][flags.wc2_petattr]??0) : 0;
        const view=env.memory.view, {offx,offy}=ttyState.windowAt(ttyState.WIN_MAP);
        const {clipx,clipy,clipxmax,clipymax}=viewport??{clipx:0,clipy:0,clipxmax:80,clipymax:21};
        const ttyLayout=wintty, unicode=ttyLayout.offset_struct_glyphinfo_gm+ttyLayout.offset_struct_glyph_map_entry_u;
        const shadow=env.requireGlobal('nomux_buf'), size=env.ctypes.size('nomux_cell');
        const messageBottom=display.toplin ? Number(window.cury) : -1;
        for(let y=clipy;y<clipymax;y++)for(let x=clipx+1;x<clipxmax;x++){
            const col=x-1+offx-clipx, row=y+offy-clipy;
            if (col<0 || col>=80 || row<=messageBottom || row>=24) continue;
            const glyph=firstGlyph+(y*80+x)*stride, representation=utf8 && Number(view.getBigUint64(glyph+unicode,true));
            const at=shadow+(row*80+col)*size;
            // Selecting petattr can leave a previously drawn pet untouched until a redraw.
            if (!(representation && view.getBigUint64(representation+ttyLayout.offset_struct_unicode_representation_utf8str,true))
                && !(view.getUint8(at+2)!==petAttr
                    && (view.getUint32(glyph+ttyLayout.offset_struct_glyphinfo_gm+ttyLayout.offset_struct_glyph_map_entry_glyphflags,true)
                        &ttyLayout.MG_PET))) continue;
            const [ch,fg,attr,decgfx]=env.memory.HEAPU8.subarray(at,at+size);
            if (blankCell(ch,fg,attr)) continue;
            if (env.landmarks?.draw(x,y,glyph)?.ch!=null) continue;
            cells.push({row,col,ch:ch||32,fg,attr,decgfx});
        }
    }
    // Preserve a stock save's omitted bounds at its load boundary. After input,
    // encode the actual viewport identically on uninterrupted and reloaded paths.
    if (viewport && env.implicitThreeLineClip && env.positionInputOffset?.()===0 && !cells.length) {
        const initial=initialThreeLineClip(globals.u.uy);
        if (clipBounds.every(key=>viewport[key]===initial[key])) viewport=undefined;
    }
    if (viewport || cells.length) return {...viewport&&{viewport},...cells.length&&{cells}};
}

// Walk the saved differences and the native map in the same row-major order.
function transferDrawn(env,globals,drawn,firstGlyph,stride){
    const show=firstGlyph===undefined && env.resolve('show_glyph');
    const displayed=!show && env.ctypes.fieldAddress('struct glyphinfo',firstGlyph,'glyph');
    const remembered=env.ctypes.fieldAddress('struct rm',globals.svl.level.locations.address,'glyph');
    const size=env.ctypes.size('struct rm'), view=env.memory.view;
    let next=0;
    for(let y=0;y<21;y++)for(let x=1;x<80;x++){
        const tile=view.getInt32(remembered+(x*21+y)*size,true);
        if(show){
            const entry=drawn[next];
            let glyph=tile;
            if(entry?.x===x && entry.y===y){
                glyph=glyphNumber(entry.glyph);
                next++;
            }
            show(x,y,glyph);
        }else{
            const glyph=view.getInt32(displayed+(y*80+x)*stride,true);
            if(glyph!==tile)drawn.push({x,y,glyph:glyphRecord(glyph)});
        }
    }
}

export function exportPresentation(env,history,screen) {
    const globals=env.globals, ttyState=tty(env), display=ttyState.ttyDisplay, window=messageWindowOf(ttyState);
    const first=globals.gg.gbuf[0][0].glyphinfo.address, stride=env.ctypes.size('gbuf_entry');
    const drawnGlyphs=[];
    transferDrawn(env,globals,drawnGlyphs,first,stride);
    const messageWindow={};
    if(history.pendingMessage)messageWindow.stagedMessages=[history.pendingMessage.text];
    if(display.toplin){
        messageWindow.currentMessages=screen?.cells?
            [screen.cells.slice(0,Number(window.cury)+1).map(rowText).join('\n')]:
            messageWindow.stagedMessages?.slice()??[];
        if(display.toplin===1 && messageWindow.currentMessages.length)messageWindow.requiresAcknowledgement=true;
    }
    const displayOptions={},mapWindow={},iflags=globals.iflags;
    const warnings=warningDefaults.map((_,index)=>globals.gw.warnsyms[index]);
    if(warnings.some((value,index)=>value!==warningDefaults[index]))displayOptions.warningCodePoints=warnings;
    const extensions={};
    if (display.dismiss_more) extensions[snap.moreKey]={key:display.dismiss_more};
    const capacity=Number(window.rows), cursor=Number(window.maxrow);
    if (history.messages.length===capacity && cursor!==1%capacity)
        extensions[snap.recall]={messagesUntilWrap:(capacity-cursor)%capacity};
    transferDisplayFlags(env,iflags,{displayOptions,mapWindow,extensions},false);
    const status=globals.gb.blstats[globals.gn.now_or_before_idx];
    const storedTime=globals.flags.time?status[botl.BL_TIME].a.a_long:globals.svm.moves;
    transferSymbolOptions(env,displayOptions,false);
    const power=status[botl.BL_ENE].rawval.a_int;
    const mapTty=captureMapTty(env,globals,display,window,first,stride);
    if (!display.toplin) {
        const at=env.requireGlobal('nomux_buf'), bytes=env.memory.HEAPU8.subarray(at,at+80*4);
        // A tty menu can leave part of row zero visible after the logical message was cleared.
        let end=bytes.length;
        while(end && blankCell(bytes[end-4],bytes[end-3],bytes[end-2]))end-=4;
        if(end)extensions[snap.inactiveRow]={bytes:Array.from(bytes.subarray(0,end))};
    }
    // Map row 20 and status row 0 share terminal row 21 in this layout.
    if (iflags.wc2_statuslines===3 && !ttyState.clipping
        && !(env.implicitOverlapRow && env.positionInputOffset?.()===0)) {
        const at=env.requireGlobal('nomux_buf')+overlapOffset;
        extensions[snap.overlapRow]={bytes:Array.from(env.memory.HEAPU8.subarray(at,at+320))};
    }
    if (mapTty) extensions[snap.ttyMap]=mapTty;
    if(displayOptions.statusHighlightTurns && displayOptions.statusHighlightRules)captureStatusHighlights(globals.gb,extensions);
    const gold=status[botl.BL_GOLD].rawval.a_long;
    if (gold!==env.invoke('money_cnt', globals.gi.invent?.address??0)) extensions[snap.displayedGold]={current:String(gold)};
    if (power!==globals.u.uen) extensions[snap.displayedPower]={current:power};
    return {format:'nethack-livesnap-presentation-1',schemaVersion:1,partId:'presentation',
        ...Object.keys(extensions).length && {extensions},
        terminal:{columns:display.cols,rows:display.rows},messageWindow,drawnGlyphs,displayOptions,
        ...Object.keys(mapWindow).length&&{mapWindow},...storedTime!==globals.svm.moves&&{statusTimeShown:String(storedTime)}};
}

export function transferDisplayFlags(env,iflags,presentation,importing){
    const {displayOptions={}, mapWindow:map={}, extensions={}}=presentation??{};
    const {customcolors,customsymbols}=iflags;
    record(iflags,displayOptions,displayFlags,importing);
    // The launch glyph map can still hold overrides from the original configuration.
    if(iflags.customcolors!==customcolors)env.invoke('reset_customcolors');
    if(iflags.customsymbols!==customsymbols)env.invoke('reset_customsymbols');
    record(iflags,map,mapFlags,importing);
    const heading=iflags.menu_headings, {color,attr}=heading;
    transferChoices(importing,displayProperties,displayOptions,[
        [env.globals.gc,'statusConditionSort','condmenu_sortorder'],
        [iflags,'menuObjectSymbols','menuobjsyms'],
        [heading,'menuHeadingColor','color',colorCodes],
        [heading,'menuHeadingAttribute','attr',attrCodes],
        [iflags,'persistentInventoryMode','perminv_mode',[0,1,2,5,6,8]],
        [iflags,'statusLines','wc2_statuslines',[2,3]]
    ]);
    transferChoices(importing,mapProperties,map,[
        [iflags,'coordinateDisplay','getpos_coords','nmcfs'],
        [iflags,'locationFilter','getloc_filter'],
        [iflags,'petHighlightAttribute','wc2_petattr',attrCodes]
    ]);
    transferStatusOptions(env,displayOptions,importing,extensions);
    if(importing && (heading.color!==color || heading.attr!==attr))
        env.invoke('adjust_menu_promptstyle',tty(env).WIN_INVEN,heading.address);
    transferMenuOptions(env,displayOptions,importing,extensions);
    if(importing)iflags.hilite_delta=BigInt(displayOptions.statusHighlightTurns??0);
    else if(iflags.hilite_delta)displayOptions.statusHighlightTurns=Number(iflags.hilite_delta);
}

export function importPresentation(env, presentation, global, turn) {
    const globals=env.globals, owner=nativeStateFor(env), memory=env.memory;
    const ttyState=tty(env), window=messageWindowOf(ttyState), display=ttyState.ttyDisplay, history=global.history;
    const {extensions:extra={}, messageWindow={}, statusTimeShown, displayOptions={}, drawnGlyphs:drawn}=presentation??{};
    if (Object.hasOwn(extra,snap.moreKey)) display.dismiss_more=extra[snap.moreKey].key;
    const lines=messageWindow.currentMessages??[];
    const visible=lines.join('\n').replace(/ +(?=\n|$)/g,'');
    const historyBytes=(text,key)=>historySpelling(env,globals,text,key==='pendingMessage'?visible:null);
    writeWishHistory(env,(history.wishHistory??[]).map(encodeNativeText));
    transferHistoryFields(env,globals,history,true,turn);
    memory.HEAPU8[env.requireGlobal('pager.whatDoesIntroShown')]=Number(history.whatDoesIntroShown ?? false);
    const cap=Number(window.rows), ring=history.messages??[];
    // The ring buffer has exactly cap slots.
    if(ring.length>cap)throw Error('Message history exceeds tty capacity');
    const {messageRecallOffset:recall=0}=history;
    // Ctrl-P tests the pointer, so only committed entries (even empty ones) get a slot.
    const storage=owner.toplHistory, data=Number(window.data), lengths=Number(window.datlen);
    storage.moves.length=0;
    memory.memset(data,0,8*cap);
    memory.memset(lengths,0,2*cap);
    // When the next write replaces the oldest entry, that entry sits at
    // the cursor followed by the unused slots, then the remaining history.
    // An insurance checkpoint fills the next slot without advancing it.
    // For a full ring, keep the newest entry at zero: combination recall
    // tests adjacency by subtraction without wrapping.
    let cursor=ring.length===cap ? 1%cap : ring.length-Number(!!history.oldestAtNextWrite);
    if (Object.hasOwn(extra,snap.recall)) {
        cursor=(cap-extra[snap.recall].messagesUntilWrap)%cap;
    }
    const iflags=globals.iflags;
    globals.gl.last_hider=history.lastHidingMonster?Number(history.lastHidingMonster.slice(8)):0;
    (displayOptions.warningCodePoints??warningDefaults).forEach((value,index)=>{globals.gw.warnsyms[index]=value;});
    const call=env.invoke;
    const rogue=globals.svd.dungeon_topology.d_rogue_level, uz=globals.u.uz;
    const activeSet=Number(!!(rogue.dnum || rogue.dlevel) && uz.dnum===rogue.dnum && uz.dlevel===rogue.dlevel);
    if(transferSymbolOptions(env,displayOptions,true) || globals.gc.currentgraphics!==activeSet){
        call('assign_graphics',activeSet);
        call('check_gold_symbol');
    }
    // reglyph_darkroom also rewrites remembered tiles, which already came from the save.
    const {S_darkroom,S_room,SYM_OFF_X,SYM_NOTHING}=layouts.symbols, symbols=globals.gs.showsyms;
    symbols[S_darkroom]=symbols[global.gameplayFlags.darkRoom && iflags.wc_color ? S_room : SYM_OFF_X+SYM_NOTHING];
    for(const [i,entry] of ring.entries()){
        const slot=history.oldestAtNextWrite&&i===0?cursor:(cursor+cap-ring.length+i)%cap;
        const text=historyBytes(entry.text,'messages:'+i), bytes=text.length+1, addr=storage.slot(slot,bytes);
        memory.writeString(addr,text);
        env.transport.storePointer(data+8*slot,addr);
        memory.view.setInt16(lengths+2*slot,bytes,true);
        storage.moves[slot]=entry.move??null;
    }
    window.maxrow=BigInt(cursor);
    // A negative distance distinguishes the oldest entry at the write slot from the live line.
    window.maxcol=BigInt(history.oldestAtNextWrite && recall===ring.length ? -recall : (cursor-recall+cap)%cap);
    for(const [buffer,key,text] of [[globals.gt.toplines,'pendingMessage',history.pendingMessage?.text],
        [globals.gp.prevmsg,'repeatSuppressionMessage',history.repeatSuppressionMessage]]){
        writeCString(memory,buffer,historyBytes(text??'',key),key);
    }
    storage.pending=history.pendingMessage;
    if(history.versionInformationInitialized)env.invoke('get_lua_version');
    owner.chronicle.length=0;
    for(const [i,entry] of (history.gameLog??[]).entries()){
        const flags=BigInt(enumMask('gameLogAttribute',entry.attributes));
        owner.chronicle.push({turn:BigInt(entry.move),text:historyBytes(entry.text,'gameLog:'+i),flags});
    }
    if(global.gameplayFlags.terrainStatus)call('classify_terrain');
    call('status_initialize',1); // Reassess fields after restoring options and polymorph.
    call('docrt_flags', drawn == null ? 0 : 1);
    if (drawn != null) {
        // Replaying saved glyphs skips the redraw that remembers which cells to erase next.
        const hero = global.hero;
        const view = hero.swallowing.active ? 'swallowed'
            : hero.inWater && hero.level !== global.dungeon.levelAnchors.waterPlane ? 'under_water' : null;
        if (view) {
            memory.view.setInt16(env.requireGlobal('display.'+view+'.lastx'),hero.position[0],true);
            memory.view.setInt16(env.requireGlobal('display.'+view+'.lasty'),hero.position[1],true);
        }
        transferDrawn(env,globals,drawn);
    }
    call('flush_screen',1);
    // A redraw can rotate the status buffers without calculating the percentage twice.
    const stats=globals.gb.blstats;
    for(const index of [botl.BL_HP,botl.BL_ENE,botl.BL_EXP]){
        const now=stats[0][index], before=stats[1][index];
        now.percent_value=before.percent_value=now.percent_value || before.percent_value;
    }
    // Restore visible map cells before message and status rows can cover them.
    const shadow=env.requireGlobal('nomux_buf');
    for (const {row,col,ch,fg,attr,decgfx} of extra[snap.ttyMap]?.cells??[])
        memory.HEAPU8.set([ch,fg,attr,decgfx],shadow+4*(row*80+col));
    if(statusTimeShown!=null){
        const svm=globals.svm,gu=globals.gu,moves=svm.moves,update=gu.update_all;
        try {
            gu.update_all=1;svm.moves=BigInt(statusTimeShown);
            call('timebot');
        } finally {svm.moves=moves;gu.update_all=update;}
    }
    if (Object.hasOwn(extra,snap.statusHighlights))
        restoreStatusHighlights(env,globals,extra[snap.statusHighlights]);
    call('tty_clear_nhwindow',ttyState.WIN_MESSAGE);
    window.curx=window.cury=0n;
    if(lines.length){
        for(const run of visible.split(decRuns)){
            if(!run)continue;
            if(decBytes.has(run[0])){
                call('graph_on');
                call('addtopl',env.services.literal(Array.from(run,ch=>decBytes.get(ch)).join('')));
                call('graph_off');
            }else{
                storage.painting=true;
                try { call('addtopl',env.services.literal(encodeNativeText(run))); }
                finally { storage.painting=false; }
            }
        }
    }
    display.toplin=!lines.length?0:messageWindow.requiresAcknowledgement?1:2;
    call('curs_on_u');
    const row=extra[snap.inactiveRow];
    if(row)memory.HEAPU8.set(row.bytes,shadow);
    const overlap=extra[snap.overlapRow];
    if(overlap)memory.HEAPU8.set(overlap.bytes,shadow+overlapOffset);
}
