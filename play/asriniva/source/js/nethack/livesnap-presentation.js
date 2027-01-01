import { COLNO, ROWNO } from '../const.js';
import { nativeStateFor, messageTimers } from './native/state-bridge.js';
import { record, transferId } from './livesnap-codec.js';
import {
    layouts, tty, writeCString, snap, defs, enumMask, maskKeys, decodeNativeText, encodeNativeText, nodes
} from './livesnap-state.js';
import { readWishHistory, writeWishHistory } from './zap.js';
import { optionLines, conditionRows, transferChoices } from './livesnap-options.js';
import { attrs, colors, transferMenuOptions } from './livesnap-menu-options.js';
import { transferSymbolOptions } from './livesnap-symbol-options.js';
import { glyphRecord, glyphNumber } from './livesnap-glyph.js';
import { DEC_TO_UNICODE } from '../dec-graphics.js';

const {botl,wintty}=layouts;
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
function transferStatusOptions(env,display,importing,extensions){
    const {gb,gc}=env.globals;
    // The v1 schema lists the 30 condtests entries in native order.
    const names=displayProperties.statusConditions.items.enum, enabled=[];
    for(const [index,row] of conditionRows(env,botl).entries()){
        const key=names[index];
        if(importing){
            const chosen=display.statusConditions?display.statusConditions.includes(key):!!row.opt;
            if(chosen!==!!row.enabled){
                const choice=env.ctypes.locate('struct condtests_t',row.address,'choice').at;
                env.invoke('condopt',index,choice,Number(!chosen));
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
                env.invoke('parse_status_hl1',env.services.literal(part),literals?.includes(index)?3:2);
        }
    }else{
        // Match status_hilite_linestr_gather order. Grouped conditions follow all field rules.
        const rules=optionLines(env,'count_status_hilites','all_options_statushilites','OPTIONS=hilite_status: ')
            .map(decodeNativeText);
        if(rules.length)display.statusHighlightRules=rules;
        if(rules.some(rule=>ambiguousText.test(rule))){
            const nativeRules=Array.from(gb.blstats[0],highlightRules).flat();
            for(const [index,{behavior}] of nativeRules.entries())
                if(behavior===botl.BL_TH_TEXTMATCH && ambiguousText.test(rules[index]))
                    (extensions[snap.statusLiterals]??={indices:[]}).indices.push(index);
        }
    }
}

const messageWindowOf=ttyState=>ttyState.windowAt(ttyState.WIN_MESSAGE);
const rowText=row=>row.map(cell=>cell.ch).join('').replace(/ +$/,'');

const clipBounds=['clipx','clipy','clipxmax','clipymax'];
// A message row and three status rows leave 20 of the terminal's 24 rows for the
// 21-row map. The view moves down once the hero reaches its last visible row.
const clippedMapRows=20;
export function initialThreeLineClip(heroY){
    const clipy=Number(heroY>=clippedMapRows-1);
    return {clipx:0,clipy,clipxmax:COLNO,clipymax:clipy+clippedMapRows};
}

// The terminal is 80x24. Each cell holds a character, foreground color, attributes and DEC graphics flag.
const ttyRows=24, ttyCellBytes=4, ttyRowBytes=COLNO*ttyCellBytes;
function ttyRow(env,row){
    const start=env.requireGlobal('nomux_buf')+row*ttyRowBytes;
    return env.memory.HEAPU8.subarray(start,start+ttyRowBytes);
}
// With three status lines, map row 20 and status row 0 share this row.
const overlappingRow=21;

// Empty cells and plain spaces with a default foreground leave no visible mark.
const space=32, gray=7;
function blankCell(ch,fg,attr){
    return (!ch || ch===space) && (!fg || fg===gray) && !attr;
}
const petAttributeBits={[botl.ATR_INVERSE]:1,[botl.ATR_BOLD]:2,[botl.ATR_ULINE]:4};

// A menu edit can leave a matching rule pending until the next field update.
// A redraw can also select a different percentage rule after a temporary one.
const highlightRules=field=>[...nodes(field.thresholds)];

function retainSelection(rules,rule){
    return rule?.behavior===botl.BL_TH_UPDOWN
        || (!rule || rules.length>1) && rules.some(other=>other.behavior!==botl.BL_TH_UPDOWN);
}

function captureStatusHighlights(gb,extensions){
    const fields=[];
    for(let index=0;index<botl.MAXBLSTATS;index++){
        const field=gb.blstats[0][index], rule=field.hilite_rule;
        const rules=highlightRules(field);
        // Equal colors and comparisons can refer to different thresholds.
        if(retainSelection(rules,rule))
            fields.push({index,selected:rules.findIndex(candidate=>candidate.address===rule?.address),time:String(field.time),changed:field.chg});
    }
    if(fields.length)extensions[snap.statusHighlights]={moves:fields.some(entry=>entry.time!=='0') ? String(gb.bl_hilite_moves) : '0',fields};
}

function restoreStatusHighlights(env,globals,saved){
    const {gb}=globals, current=gb.blstats[globals.gn.now_or_before_idx], update=env.resolve('tty_status_update');
    gb.bl_hilite_moves=BigInt(saved.moves);
    for(const {index,selected,time,changed} of saved.fields){
        const rule=highlightRules(gb.blstats[0][index])[selected];
        for(const bank of [0,1]){
            const field=gb.blstats[bank][index];
            field.hilite_rule=rule||0;
            field.time=BigInt(time);
            field.chg=changed;
        }
        const field=current[index];
        if(!globals.gv.valset[index])env.invoke('anything_to_s',field.val,field.a.address,field.anytype);
        update(index,field.val,0,field.percent_value,rule?.coloridx??botl.NO_COLOR,0);
    }
    update(botl.BL_FLUSH,0,0,0,0,0);
}

// Farlook starts with the map symbol's single native byte and eight spaces. That byte is
// written as the Latin-1 character with the same code. All other native text is UTF-8.
const farlookSymbol=/((?:^|  )[\x80-\xff](?= {8}))/;
const convertMessage=(text,convert)=>text.split(farlookSymbol)
    .map((part,i)=>i%2 ? part : convert(part)).join('');
const decodeMessage=bytes=>convertMessage(bytes,decodeNativeText);

// allmain copies the byte-limited plname into the greeting and first log entry.
function encodeMessage(env,globals,text){
    const bytes=convertMessage(text,encodeNativeText);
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
function transferHistoryFields(env,globals,history,importing,turn){
    transferChoices(importing,defs.historyState.properties,history,[
        [globals.iflags,'lastMessageKind','last_msg'],
        [env.enableUhitm().context,'nextCleaverSweepDirection','cleave_clockwise',[1,0]],
        [turn,'pendingDelayedShapeChange','mvl_change']
    ]);
    const timers=messageTimers(env);
    for(const [key,mapping] of Object.entries(historyFields))
        record(timers[key]??globals[key],history,mapping,importing,key!=='gs');
    record(globals.iflags,history,{choices: {lastMentionedDecor:['prev_decor', 'terrain']}},importing,true);
    transferId(importing,globals.gl,'last_hider',history,'lastHidingMonster','monster');
}

export function readHistory(env,turn={mvl_change:0}){
    const {globals}=env, owner=nativeStateFor(env), ttyState=tty(env), window=messageWindowOf(ttyState);
    const {moves}=owner.toplHistory, capacity=Number(window.rows), cursor=Number(window.maxrow);
    const messages=[], data=Number(window.data);
    let oldest;
    for(let i=0;i<capacity;i++){
        const slot=(cursor+i)%capacity, addr=env.transport.pointer(data+8*slot);
        if(!addr)continue;
        const move=moves[slot], text=decodeMessage(env.memory.readString(addr));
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
    if(text)out.pendingMessage={text:decodeMessage(text),...pending?.move!=null&&{move:pending.move}};
    else if(pending?.text==='')out.pendingMessage=pending;
    const prev=env.memory.readString(globals.gp.prevmsg.address);
    if(prev)out.repeatSuppressionMessage=decodeMessage(prev);
    return out;
}

function captureMapTty(env,globals,display,window,firstGlyph,stride){
    const ttyState=tty(env);
    let viewport=ttyState.clipping ? Object.fromEntries(clipBounds.map(name=>[name,ttyState[name]])) : undefined;
    const cells=[], flags=globals.iflags, {view}=env.memory;
    const utf8=globals.gs.symset[globals.gc.currentgraphics].handling===wintty.H_UTF8 &&
        (globals.tty_procs.wincap2 & BigInt(wintty.WC2_U_UTF8STR));
    const petAttr=flags.wc_hilite_pet ? petAttributeBits[flags.wc2_petattr]??0 : 0;
    const {offx,offy}=ttyState.windowAt(ttyState.WIN_MAP);
    const {clipx,clipy,clipxmax,clipymax}=viewport??{clipx:0,clipy:0,clipxmax:COLNO,clipymax:ROWNO};
    const mapEntry=wintty.offset_struct_glyphinfo_gm;
    const messageBottom=display.toplin ? Number(window.cury) : -1;
    for(let y=clipy;y<clipymax;y++){
        const row=y+offy-clipy;
        if(row<=messageBottom || row>=ttyRows)continue;
        const rowBytes=ttyRow(env,row);
        for(let x=clipx+1;x<clipxmax;x++){
            const col=x-1+offx-clipx;
            if(col<0 || col>=COLNO)continue;
            const glyph=firstGlyph+(y*COLNO+x)*stride;
            const unicode=utf8 && Number(view.getBigUint64(glyph+mapEntry+wintty.offset_struct_glyph_map_entry_u,true));
            const drawnAsUnicode=unicode && view.getBigUint64(unicode+wintty.offset_struct_unicode_representation_utf8str,true);
            const cell=col*ttyCellBytes, [ch,fg,attr,decgfx]=rowBytes.subarray(cell,cell+ttyCellBytes);
            // Selecting petattr can leave a previously drawn pet untouched until a redraw.
            const staleHighlight=attr!==petAttr
                && view.getUint32(glyph+mapEntry+wintty.offset_struct_glyph_map_entry_glyphflags,true) & wintty.MG_PET;
            if(!drawnAsUnicode && !staleHighlight || blankCell(ch,fg,attr))continue;
            const landmark=env.landmarks?.draw(x,y,glyph);
            if(landmark?.ch!=null && !landmark.utf8)continue;
            cells.push({row,col,ch:ch||space,fg,attr,decgfx});
        }
    }
    // Preserve a stock save's omitted bounds at its load boundary. After input,
    // encode the actual viewport identically on uninterrupted and reloaded paths.
    if(viewport && env.implicitThreeLineClip && env.positionInputOffset?.()===0 && !cells.length){
        const initial=initialThreeLineClip(globals.u.uy);
        if(clipBounds.every(key=>viewport[key]===initial[key]))viewport=undefined;
    }
    if(viewport || cells.length)return {...viewport&&{viewport},...cells.length&&{cells}};
}

// Walk the saved differences and the native map in the same row-major order.
function transferDrawn(env,globals,drawn,firstGlyph,stride){
    const show=firstGlyph===undefined && env.resolve('show_glyph');
    const displayed=!show && env.ctypes.fieldAddress('struct glyphinfo',firstGlyph,'glyph');
    const remembered=env.ctypes.fieldAddress('struct rm',globals.svl.level.locations.address,'glyph');
    const size=env.ctypes.size('struct rm'), {view}=env.memory;
    let next=0;
    for(let y=0;y<ROWNO;y++)for(let x=1;x<COLNO;x++){
        const tile=view.getInt32(remembered+(x*ROWNO+y)*size,true);
        if(show){
            const entry=drawn[next];
            let glyph=tile;
            if(entry?.x===x && entry.y===y){
                glyph=glyphNumber(entry.glyph);
                next++;
            }
            show(x,y,glyph);
        }else{
            const glyph=view.getInt32(displayed+(y*COLNO+x)*stride,true);
            if(glyph!==tile)drawn.push({x,y,glyph:glyphRecord(glyph)});
        }
    }
}

export function exportPresentation(env,history,screen){
    const {globals}=env, ttyState=tty(env), display=ttyState.ttyDisplay, window=messageWindowOf(ttyState);
    const first=globals.gg.gbuf[0][0].glyphinfo.address, stride=env.ctypes.size('gbuf_entry');
    const drawnGlyphs=[];
    transferDrawn(env,globals,drawnGlyphs,first,stride);
    const messageWindow={};
    if(history.pendingMessage)messageWindow.stagedMessages=[history.pendingMessage.text];
    // Ctrl-P with nothing to recall leaves a blank line, which is not a message.
    const shown=!display.toplin ? '' : screen?.cells ? screen.cells.slice(0,Number(window.cury)+1).map(rowText).join('\n')
        : history.pendingMessage?.text;
    if(shown?.trim()){
        messageWindow.currentMessages=[shown];
        if(display.toplin===wintty.TOPLINE_NEED_MORE)messageWindow.requiresAcknowledgement=true;
    }
    const displayOptions={}, mapWindow={}, {iflags}=globals;
    const warnings=warningDefaults.map((_,index)=>globals.gw.warnsyms[index]);
    if(warnings.some((value,index)=>value!==warningDefaults[index]))displayOptions.warningCodePoints=warnings;
    const extensions={};
    if(display.dismiss_more)extensions[snap.moreKey]={key:display.dismiss_more};
    const capacity=Number(window.rows), cursor=Number(window.maxrow);
    if(history.messages.length===capacity && cursor!==1%capacity)
        extensions[snap.recall]={messagesUntilWrap:(capacity-cursor)%capacity};
    transferDisplayFlags(env,iflags,{displayOptions,mapWindow,extensions},false);
    const status=globals.gb.blstats[globals.gn.now_or_before_idx];
    const storedTime=globals.flags.time?status[botl.BL_TIME].a.a_long:globals.svm.moves;
    transferSymbolOptions(env,displayOptions,false);
    const power=status[botl.BL_ENE].rawval.a_int;
    const mapTty=captureMapTty(env,globals,display,window,first,stride);
    if(!display.toplin){
        const bytes=ttyRow(env,0);
        // A tty menu can leave part of row zero visible after the logical message was cleared.
        let end=bytes.length;
        while(end && blankCell(...bytes.subarray(end-ttyCellBytes,end)))end-=ttyCellBytes;
        if(end)extensions[snap.inactiveRow]={bytes:Array.from(bytes.subarray(0,end))};
    }
    if(iflags.wc2_statuslines===3 && !ttyState.clipping
        && !(env.implicitOverlapRow && env.positionInputOffset?.()===0))
        extensions[snap.overlapRow]={bytes:Array.from(ttyRow(env,overlappingRow))};
    if(mapTty)extensions[snap.ttyMap]=mapTty;
    if(displayOptions.statusHighlightTurns && displayOptions.statusHighlightRules)captureStatusHighlights(globals.gb,extensions);
    const gold=status[botl.BL_GOLD].rawval.a_long;
    const burden=status[botl.BL_CAP].a.a_int;
    if(gold!==env.invoke('money_cnt',globals.gi.invent?.address??0))extensions[snap.displayedGold]={current:String(gold)};
    if(power!==globals.u.uen)extensions[snap.displayedPower]={current:power};
    if(burden!==env.invoke('near_capacity'))extensions[snap.displayedBurden]={current:burden};
    return {format:'nethack-livesnap-presentation-1',schemaVersion:1,partId:'presentation',
        ...Object.keys(extensions).length && {extensions},
        terminal:{columns:display.cols,rows:display.rows},messageWindow,drawnGlyphs,displayOptions,
        ...Object.keys(mapWindow).length&&{mapWindow},...storedTime!==globals.svm.moves&&{statusTimeShown:String(storedTime)}};
}

export function transferDisplayFlags(env,iflags,presentation,importing){
    const {displayOptions={},mapWindow:map={},extensions={}}=presentation??{};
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

// Restore the ring of past messages, the pending line and the game log.
function importHistory(env,window,history,combinationRecall,turn){
    const {globals,memory}=env, owner=nativeStateFor(env);
    const historyBytes=text=>encodeMessage(env,globals,text);
    writeWishHistory(env,(history.wishHistory??[]).map(encodeNativeText));
    transferHistoryFields(env,globals,history,true,turn);
    memory.HEAPU8[env.requireGlobal('pager.whatDoesIntroShown')]=Number(history.whatDoesIntroShown ?? false);
    const capacity=Number(window.rows), messages=history.messages??[];
    if(messages.length>capacity)throw Error('Message history exceeds tty capacity');
    const {messageRecallOffset:recall=0}=history;
    // Ctrl-P tests the pointer, so only committed entries (even empty ones) get a slot.
    const storage=owner.toplHistory, data=Number(window.data), lengths=Number(window.datlen);
    storage.moves.length=0;
    memory.memset(data,0,8*capacity);
    memory.memset(lengths,0,2*capacity);
    // When the next write replaces the oldest entry, that entry sits at
    // the cursor followed by the unused slots, then the remaining history.
    // An insurance checkpoint fills the next slot without advancing it.
    // For a full ring, keep the newest entry at zero: combination recall
    // tests adjacency by subtraction without wrapping.
    let cursor=messages.length===capacity ? 1%capacity : messages.length-Number(!!history.oldestAtNextWrite);
    if(combinationRecall)cursor=(capacity-combinationRecall.messagesUntilWrap)%capacity;
    for(const [index,entry] of messages.entries()){
        const slot=history.oldestAtNextWrite&&index===0?cursor:(cursor+capacity-messages.length+index)%capacity;
        const text=historyBytes(entry.text), size=text.length+1, address=storage.slot(slot,size);
        memory.writeString(address,text);
        env.transport.storePointer(data+8*slot,address);
        memory.view.setInt16(lengths+2*slot,size,true);
        storage.moves[slot]=entry.move??null;
    }
    window.maxrow=BigInt(cursor);
    // A negative distance distinguishes the oldest entry at the write slot from the live line.
    window.maxcol=BigInt(history.oldestAtNextWrite && recall===messages.length ? -recall : (cursor-recall+capacity)%capacity);
    writeCString(memory,globals.gt.toplines,historyBytes(history.pendingMessage?.text??''),'pendingMessage');
    writeCString(memory,globals.gp.prevmsg,historyBytes(history.repeatSuppressionMessage??''),'repeatSuppressionMessage');
    storage.pending=history.pendingMessage;
    if(history.versionInformationInitialized)env.invoke('get_lua_version');
    owner.chronicle.length=0;
    for(const entry of history.gameLog??[]){
        const flags=BigInt(enumMask('gameLogAttribute',entry.attributes));
        owner.chronicle.push({turn:BigInt(entry.move),text:historyBytes(entry.text),flags});
    }
}

function importMapSymbols(env,presentation,darkRoom){
    const {globals}=env, {displayOptions={}}=presentation??{}, {uz}=globals.u;
    if(presentation)
        (displayOptions.warningCodePoints??warningDefaults).forEach((value,index)=>{globals.gw.warnsyms[index]=value;});
    const rogue=globals.svd.dungeon_topology.d_rogue_level;
    const activeSet=Number(!!(rogue.dnum || rogue.dlevel) && uz.dnum===rogue.dnum && uz.dlevel===rogue.dlevel);
    if((presentation && transferSymbolOptions(env,displayOptions,true)) || globals.gc.currentgraphics!==activeSet){
        env.invoke('assign_graphics',activeSet);
        env.invoke('check_gold_symbol');
    }
    // reglyph_darkroom also rewrites remembered tiles, which already came from the save.
    const {S_darkroom,S_room,SYM_OFF_X,SYM_NOTHING}=layouts.symbols, symbols=globals.gs.showsyms;
    symbols[S_darkroom]=symbols[darkRoom && globals.iflags.wc_color ? S_room : SYM_OFF_X+SYM_NOTHING];
}

export function importPresentation(env,presentation,global,turn){
    const {globals,memory}=env, call=env.invoke;
    const ttyState=tty(env), window=messageWindowOf(ttyState), display=ttyState.ttyDisplay;
    const {extensions={},messageWindow={},statusTimeShown,drawnGlyphs}=presentation??{};
    const {[snap.moreKey]:moreKey,[snap.recall]:combinationRecall,[snap.ttyMap]:mapTty,[snap.statusHighlights]:statusHighlights,
        [snap.inactiveRow]:inactiveRow,[snap.overlapRow]:overlap}=extensions;
    if(moreKey)display.dismiss_more=moreKey.key;
    importMapSymbols(env,presentation,global.gameplayFlags.darkRoom);
    importHistory(env,window,global.history,combinationRecall,turn);
    if(global.gameplayFlags.terrainStatus)call('classify_terrain');
    call('status_initialize',1); // Reassess fields after restoring options and polymorph.
    call('docrt_flags',drawnGlyphs==null ? 0 : 1);
    if(drawnGlyphs!=null){
        // Replaying saved glyphs skips the redraw that remembers which cells to erase next.
        const {hero}=global;
        const view=hero.swallowing.active ? 'swallowed'
            : hero.inWater && hero.level!==global.dungeon.levelAnchors.waterPlane ? 'under_water' : null;
        if(view){
            for(const [index,axis] of ['x','y'].entries())
                memory.view.setInt16(env.requireGlobal('display.'+view+'.last'+axis),hero.position[index],true);
        }
        transferDrawn(env,globals,drawnGlyphs);
    }
    call('flush_screen',1);
    // A redraw can rotate the status buffers without calculating the percentage twice.
    const stats=globals.gb.blstats;
    for(const index of [botl.BL_HP,botl.BL_ENE,botl.BL_EXP]){
        const now=stats[0][index], before=stats[1][index];
        now.percent_value=before.percent_value=now.percent_value || before.percent_value;
    }
    // Restore visible map cells before message and status rows can cover them.
    for(const {row,col,ch,fg,attr,decgfx} of mapTty?.cells??[])
        ttyRow(env,row).set([ch,fg,attr,decgfx],col*ttyCellBytes);
    if(statusTimeShown!=null){
        const {svm,gu}=globals,{moves}=svm,{update_all}=gu;
        try {
            gu.update_all=1;svm.moves=BigInt(statusTimeShown);
            call('timebot');
        } finally {svm.moves=moves;gu.update_all=update_all;}
    }
    if(statusHighlights)restoreStatusHighlights(env,globals,statusHighlights);
    call('tty_clear_nhwindow',ttyState.WIN_MESSAGE);
    window.curx=window.cury=0n;
    const lines=messageWindow.currentMessages??[];
    paintMessages(env,lines.join('\n').replace(/ +(?=\n|$)/g,''));
    display.toplin=!lines.length ? wintty.TOPLINE_EMPTY
        : messageWindow.requiresAcknowledgement ? wintty.TOPLINE_NEED_MORE : wintty.TOPLINE_NON_EMPTY;
    call('curs_on_u');
    if(inactiveRow)ttyRow(env,0).set(inactiveRow.bytes);
    if(overlap)ttyRow(env,overlappingRow).set(overlap.bytes);
}

function paintMessages(env,text){
    const call=env.invoke, storage=nativeStateFor(env).toplHistory;
    for(const run of text.split(decRuns)){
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
