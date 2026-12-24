import { defsyms } from '../ported/drawing.js';
import { nativeStateFor, messageTimers } from './native/state-bridge.js';
import { tty, signed64, writeCString, snap, defs, scalars, invalidState, enumMask, maskKeys, decodeNativeText, encodeNativeText, invalid } from './livesnap-state.js';
import { readWishHistory, writeWishHistory } from './zap.js';
import layouts from '../wasm/tu-layouts.json' with {type:'json'};
import { optionLines, conditionRows, transferChoices } from './livesnap-options.js';
import { attrs, colors, patternSpellings, savePattern, transferMenuOptions } from './livesnap-menu-options.js';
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
const displayFlags=`useColor:!wc_color
    useInverse:!wc_inverse
    customColors:!customcolors
    customSymbols:!customsymbols
    hitPointBar:?wc2_hitpointbar
    persistentInventory:?perm_invent
    menuOverlay:!menu_overlay
    useMenuColor:?use_menu_color
    topScoresWindow:?toptenwin`;
const mapFlags=`highlightPets:?wc_hilite_pet
    highlightObjectPiles:?hilite_pile
    useLocationMenus:?getloc_usemenu
    skipSimilarTerrain:?getloc_moveskip`;
const displayProperties=defs.displayOptionsPresentation.properties;
const mapProperties=defs.mapWindowPresentation.properties;
const warningDefaults=displayProperties.warningCodePoints.default;
const attrCodes=displayProperties.menuHeadingAttribute.enum.map(name=>attrs.indexOf(name));
const colorCodes=displayProperties.menuHeadingColor.enum.map(name=>colors.indexOf(name));
const ambiguousText=/^(?:weapon|armor|terrain|dungeon-level|version)\/(?:always|changed|up|down|[^/]*\/.*)\/[^/]+$/i;
function transferStatusOptions(env, display, writing, extensions) {
    const {gb,gc}=env.globals;
    // The v1 schema lists the 30 condtests entries in native order.
    const names=displayProperties.statusConditions.items.enum, enabled=[];
    for(const [n,row] of conditionRows(env,botl).entries()){
        const key=names[n];
        if(writing){
            const chosen=display.statusConditions?display.statusConditions.includes(key):!!row.opt;
            if(chosen!==!!row.enabled){
                const choice=env.ctypes.locate('struct condtests_t',row.address,'choice').at;
                env.invoke('condopt', n,choice,Number(!chosen));
            }
        }else{
            if(row.enabled)enabled.push(key);
            if(!!row.enabled!==!!row.opt)display.statusConditions=enabled;
        }
    }
    if(writing){
        env.invoke('clear_status_hilites');
        for(let n=0;n<gc.cond_hilites.length;n++)gc.cond_hilites[n]=0n;
        const rules=display.statusHighlightRules??[], spellings=patternSpellings(rules,extensions,snap.statusBytes,null);
        const literals=extensions?.[snap.statusLiterals]?.indices;
        if(extensions && Object.hasOwn(extensions,snap.statusLiterals) && (!Array.isArray(literals)
            || !literals.length || literals.some((i,n)=>!Number.isInteger(i) || i<=(literals[n-1]??-1) || !ambiguousText.test(rules[i]))))
            throw Error('Invalid status literal');
        for(const [index,rule] of rules.entries()){
            // The writer coalesces conditions, but botl.c splitsubfields accepts only 15 at once.
            const text=spellings?.get(index)??encodeNativeText(rule);
            const group=/^condition\/([^/]+)\/([^/]+)$/.exec(text);
            const parts=group ? group[1].split('+').map(key=>'condition/'+key+'/'+group[2]) : [text];
            for(const part of parts)
                if(!env.invoke('parse_status_hl1', env.services.literal(part),literals?.includes(index)?3:2))throw Error('Invalid status highlight '+rule);
        }
    }else{
        // Match status_hilite_linestr_gather order. Grouped conditions follow all field rules.
        const rules=optionLines(env,'count_status_hilites','all_options_statushilites','OPTIONS=hilite_status: ')
            .map((line,i)=>savePattern(line,extensions,snap.statusBytes,i));
        if(rules.length)display.statusHighlightRules=rules;
        if(rules.some(rule=>ambiguousText.test(rule))){
            let index=0;
            for(const field of gb.blstats[0])
                for(let r=field.thresholds;r;r=r.next,index++)
                    if(r.behavior===botl.BL_TH_TEXTMATCH && ambiguousText.test(rules[index]))
                        (extensions[snap.statusLiterals]??={indices:[]}).indices.push(index);
        }
    }
}

const messageWindowOf=t=>t.windowAt(t.WIN_MESSAGE);
const rowText=row=>row.map(cell=>cell.ch).join('').replace(/ +$/,'');

const clipBounds = ['clipx','clipy','clipxmax','clipymax'];
export function initialThreeLineClip(heroY) {
    const clipy=Number(heroY>=19);
    return {clipx:0,clipy,clipxmax:80,clipymax:clipy+20};
}

const overlapOffset=21*80*4;

// Empty cells and plain spaces with a default foreground leave no visible mark.
export function blankCell(ch,fg,attr) {
    return (!ch || ch===32) && (!fg || fg===7) && !attr;
}

// A menu edit can leave a matching rule pending until the next field update.
// A redraw can also select a different percentage rule after a temporary one.
function highlightRules(field) {
    const rules=[];
    for (let r=field.thresholds;r;r=r.next) rules.push(r);
    return rules;
}

function retainSelection(rules,rule) {
    return rule?.behavior===botl.BL_TH_UPDOWN
        || (!rule || rules.length>1) && rules.some(r=>r.behavior!==botl.BL_TH_UPDOWN);
}

function captureStatusHighlights(gb,extensions) {
    const fields=[];
    for (let index=0;index<botl.MAXBLSTATS;index++) {
        const field=gb.blstats[0][index], rule=field.hilite_rule;
        const rules=highlightRules(field);
        // Equal colors and comparisons can refer to different thresholds.
        if (retainSelection(rules,rule))
            fields.push({index,selected:rules.findIndex(r=>r.address===rule?.address),time:String(field.time),changed:field.chg});
    }
    if (fields.length) extensions[snap.statusHighlights]={moves:fields.some(f=>f.time!=='0') ? String(gb.bl_hilite_moves) : '0',fields};
}

function restoreStatusHighlights(env,G,saved) {
    const gb=G.gb, current=gb.blstats[G.gn.now_or_before_idx], update=env.resolve('tty_status_update');
    if (!G.iflags.hilite_delta || !signed64(saved?.moves) || !Array.isArray(saved.fields) || !saved.fields.length || saved.fields.length>botl.MAXBLSTATS)
        invalidState('status highlight timers');
    gb.bl_hilite_moves=BigInt(saved.moves);
    let previous=-1;
    for (const {index,selected,relation,color,time,changed,behavior=botl.BL_TH_UPDOWN} of saved.fields) {
        if (!Number.isInteger(index) || index<=previous || index>=botl.MAXBLSTATS || !signed64(time) || (changed!==0 && changed!==1))
            invalidState('status highlight field');
        previous=index;
        const rules=highlightRules(gb.blstats[0][index]);
        // Older snapshots identified the first match by its visible properties.
        const rule=selected===undefined
            ? rules.find(r=>r.behavior===behavior && r.rel===relation && r.coloridx===color)
            : Number.isInteger(selected) && rules[selected];
        if (!retainSelection(rules,rule) || !rule && !(selected===-1
            || selected===undefined && behavior===null && relation===null && color===botl.NO_COLOR))
            invalidState('status highlight rule');
        for (const bank of [0,1]) {
            const field=gb.blstats[bank][index];
            field.hilite_rule=rule||0;
            field.time=BigInt(time);
            field.chg=changed;
        }
        const field=current[index];
        if (!G.gv.valset[index]) env.invoke('anything_to_s', field.val,field.a.address,field.anytype);
        update(index,field.val,0,field.percent_value,rule?.coloridx??botl.NO_COLOR,0);
    }
    update(botl.BL_FLUSH,0,0,0,0,0);
}

// allmain copies the byte-limited plname into the greeting and first log entry.
function historySpelling(env,G,text,extension,line) {
    const bytes=encodeNativeText(text);
    if(extension!==snap.messageBytes || !text.includes('\uFFFD'))return bytes;
    // Farlook prefixes its description with a single tty byte and eight spaces.
    if(text.startsWith('\uFFFD        ')){
        const shown=line?.slice(1)===text.slice(1) ? decBytes.get(line[0]) : undefined;
        let symbol=shown && (shown.charCodeAt(0)|128);
        if(!symbol){
            // pager.c lists the monster interior first when a map glyph doubles as a swallow symbol.
            const body=text.slice(9), terrain=body.replace(/^the interior of a monster or /,'');
            const first=terrain.split(/ or | \(|\n/,1)[0].replace(/^(?:an?|the) /,'');
            const symbols=G.gs.showsyms, liquid=liquids.get(first);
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
    const raw=env.memory.readString(G.svp.plname.address), name=decodeNativeText(raw);
    if(name.endsWith('\uFFFD') && (text.includes(' '+name+', welcome to NetHack!')
        || (text.startsWith(name+' the ') && text.endsWith(' entered the dungeon'))))
        return bytes.replace(encodeNativeText(name),()=>raw);
    return bytes;
}

// The recall cursor, ring position, pager and Lua flags need their own restore logic.
const historyFields={
    gs: `simpleOptionsHelpEnabled:?simple_options_help`,
    gw: `warningArtifactVisibleMonsterCount:warn_obj_cnt`,
    ga: `autoSelectHintWithoutConfirmationCount:A_first_hint
        autoSelectHintWithConfirmationCount:A_second_hint`,
    weapon: `returningWeaponMessageCooldownMove:$do_not_annoy`,
    siege: `elementalSiegeMessageCooldownMove:$value`,
    cannibal: `lastCannibalismCheckMove:$value`
};
function transferHistoryFields(env,G,h,writing,turn) {
    transferChoices(writing,defs.historyState.properties,h,[
        [G.iflags,'lastMessageKind','last_msg'],
        [env.enableUhitm().context,'nextCleaverSweepDirection','cleave_clockwise',[1,0]],
        [turn,'pendingDelayedShapeChange','mvl_change']
    ]);
    const timers=messageTimers(env);
    for(const [key,mapping] of Object.entries(historyFields))
        scalars(timers[key]??G[key],h,mapping,writing,key!=='gs');
    scalars(G.iflags,h,'lastMentionedDecor:prev_decor:terrain',writing,true);
}

export function readHistory(env, extensions = {}, screen, turn = {mvl_change:0}) {
    const G=env.globals, owner=nativeStateFor(env), t=tty(env), w=messageWindowOf(t);
    const moves=owner.toplHistory.moves, capacity=Number(w.rows), cursor=Number(w.maxrow);
    function historyText(bytes, key, extension = snap.messageBytes) {
        const text=decodeNativeText(bytes);
        if(text.includes('\uFFFD') && historySpelling(env,G,text,extension,
            key==='pendingMessage' && t.ttyDisplay.toplin && !w.cury && screen ? rowText(screen.cells[0]) : null)!==bytes)
            (extensions[extension]??={})[key]=Array.from(bytes,ch=>ch.charCodeAt(0));
        return text;
    }
    const messages=[], data=Number(w.data);
    let oldest;
    for(let i=0;i<capacity;i++) {
        const slot=(cursor+i)%capacity, addr=env.transport.pointer(data+8*slot);
        if(!addr) continue;
        const move=moves[slot], text=historyText(env.memory.readString(addr),'messages:'+messages.length);
        oldest??=slot;
        messages.push({text,...move!=null&&{move}});
    }
    const out={messages,gameLog:owner.chronicle.map((entry,i)=>({
        move:String(entry.turn),text:historyText(entry.text,'gameLog:'+i),
        ...(entry.flags && {attributes:maskKeys('gameLogAttribute',Number(entry.flags))})
    }))};
    const wishes=readWishHistory(env);
    if(wishes.length)out.wishHistory=wishes.map((bytes,i)=>historyText(bytes,i,snap.wishBytes));
    transferHistoryFields(env,G,out,false,turn);
    if(env.memory.HEAPU8[G.gl.lua_ver.address])out.versionInformationInitialized=true;
    if(env.memory.HEAPU8[env.requireGlobal('pager.whatDoesIntroShown')])out.whatDoesIntroShown=true;
    if(oldest===cursor)out.oldestAtNextWrite=true;
    const recall=Number(w.maxcol), offset=recall<0 ? -recall : (cursor-recall+capacity)%capacity;
    if(offset)out.messageRecallOffset=Math.min(offset,messages.length);
    const text=env.memory.readString(G.gt.toplines.address), {pending}=owner.toplHistory;
    if(text)out.pendingMessage={text:historyText(text,'pendingMessage'),...pending?.move!=null&&{move:pending.move}};
    else if(pending?.text==='')out.pendingMessage=pending;
    const prev=env.memory.readString(G.gp.prevmsg.address);
    if(prev)out.repeatSuppressionMessage=historyText(prev,'repeatSuppressionMessage');
    if(G.gl.last_hider)out.lastHidingMonster='monster:'+G.gl.last_hider;
    return out;
}

function captureMapTty(env, G, display, window, firstGlyph, stride) {
    const t=tty(env);
    let viewport=t.clipping ? Object.fromEntries(clipBounds.map(name=>[name,t[name]])) : undefined;
    const cells=[];
    const utf8=G.gs.symset[G.gc.currentgraphics].handling===wintty.H_UTF8 &&
        (G.tty_procs.wincap2 & BigInt(wintty.WC2_U_UTF8STR));
    {
        const flags=G.iflags;
        const petAttr=flags.wc_hilite_pet ? ([0,2,0,0,4,0,0,1][flags.wc2_petattr]??0) : 0;
        const view=env.memory.view, {offx,offy}=t.windowAt(t.WIN_MAP);
        const {clipx,clipy,clipxmax,clipymax}=viewport??{clipx:0,clipy:0,clipxmax:80,clipymax:21};
        const L=wintty, unicode=L.offset_struct_glyphinfo_gm+L.offset_struct_glyph_map_entry_u;
        const shadow=env.requireGlobal('nomux_buf'), size=env.ctypes.size('nomux_cell');
        const messageBottom=display.toplin ? Number(window.cury) : -1;
        for(let y=clipy;y<clipymax;y++)for(let x=clipx+1;x<clipxmax;x++){
            const col=x-1+offx-clipx, row=y+offy-clipy;
            if (col<0 || col>=80 || row<=messageBottom || row>=24) continue;
            const glyph=firstGlyph+(y*80+x)*stride, u=utf8 && Number(view.getBigUint64(glyph+unicode,true));
            const at=shadow+(row*80+col)*size;
            // Selecting petattr can leave a previously drawn pet untouched until a redraw.
            if (!(u && view.getBigUint64(u+L.offset_struct_unicode_representation_utf8str,true))
                && !(view.getUint8(at+2)!==petAttr && (view.getUint32(glyph+L.offset_struct_glyphinfo_gm+L.offset_struct_glyph_map_entry_glyphflags,true)&L.MG_PET))) continue;
            const [ch,fg,attr,decgfx]=env.memory.HEAPU8.subarray(at,at+size);
            if (blankCell(ch,fg,attr)) continue;
            if (env.landmarks?.draw(x,y,glyph)?.ch!=null) continue;
            cells.push({row,col,ch:ch||32,fg,attr,decgfx});
        }
    }
    // Preserve a stock save's omitted bounds at its load boundary. After input,
    // encode the actual viewport identically on uninterrupted and reloaded paths.
    if (viewport && env.implicitThreeLineClip && env.positionInputOffset?.()===0 && !cells.length) {
        const initial=initialThreeLineClip(G.u.uy);
        if (clipBounds.every(key=>viewport[key]===initial[key])) viewport=undefined;
    }
    if (viewport || cells.length) return {...viewport&&{viewport},...cells.length&&{cells}};
}

// Walk the saved differences and the native map in the same row-major order.
function transferDrawn(env,G,drawn,firstGlyph,stride){
    const show=firstGlyph===undefined && env.resolve('show_glyph');
    const displayed=!show && env.ctypes.fieldAddress('struct glyphinfo',firstGlyph,'glyph');
    const remembered=env.ctypes.fieldAddress('struct rm',G.svl.level.locations.address,'glyph');
    const size=env.ctypes.size('struct rm'), view=env.memory.view;
    let next=0;
    for(let y=0;y<21;y++)for(let x=1;x<80;x++){
        const tile=view.getInt32(remembered+(x*21+y)*size,true);
        if(show){
            const entry=drawn[next];
            let glyph=tile;
            if(entry?.x===x && entry.y===y){
                glyph=glyphNumber(entry.glyph);
                if(glyph===tile)invalidState('redundant drawn glyph');
                next++;
            }
            show(x,y,glyph);
        }else{
            const glyph=view.getInt32(displayed+(y*80+x)*stride,true);
            if(glyph!==tile)drawn.push({x,y,glyph:glyphRecord(glyph)});
        }
    }
    if(show && next!==drawn.length)invalidState('drawn glyph order or position');
}

export function readPresentation(env,history,screen) {
    const G=env.globals, t=tty(env), display=t.ttyDisplay, window=messageWindowOf(t);
    const first=G.gg.gbuf[0][0].glyphinfo.address, stride=env.ctypes.size('gbuf_entry');
    const drawnGlyphs=[];
    transferDrawn(env,G,drawnGlyphs,first,stride);
    const messageWindow={};
    if(history.pendingMessage)messageWindow.stagedMessages=[history.pendingMessage.text];
    if(display.toplin){
        messageWindow.currentMessages=screen?.cells?
            [screen.cells.slice(0,Number(window.cury)+1).map(rowText).join('\n')]:
            messageWindow.stagedMessages?.slice()??[];
        if(display.toplin===1 && messageWindow.currentMessages.length)messageWindow.requiresAcknowledgement=true;
    }
    const displayOptions={},mapWindow={},i=G.iflags;
    const warnings=warningDefaults.map((_,n)=>G.gw.warnsyms[n]);
    if(warnings.some((value,n)=>value!==warningDefaults[n]))displayOptions.warningCodePoints=warnings;
    const extensions={};
    if (display.dismiss_more) extensions[snap.moreKey]={key:display.dismiss_more};
    const capacity=Number(window.rows), cursor=Number(window.maxrow);
    if (history.messages.length===capacity && cursor!==1%capacity)
        extensions[snap.recall]={messagesUntilWrap:(capacity-cursor)%capacity};
    transferDisplayFlags(env,i,{displayOptions,mapWindow,extensions},false);
    const status=G.gb.blstats[G.gn.now_or_before_idx];
    const storedTime=G.flags.time?status[botl.BL_TIME].a.a_long:G.svm.moves;
    transferSymbolOptions(env,displayOptions,false);
    const power=status[botl.BL_ENE].rawval.a_int;
    const mapTty=captureMapTty(env,G,display,window,first,stride);
    if (!display.toplin) {
        const at=env.requireGlobal('nomux_buf'), bytes=env.memory.HEAPU8.subarray(at,at+80*4);
        // A tty menu can leave part of row zero visible after the logical message was cleared.
        let end=bytes.length;
        while(end && blankCell(bytes[end-4],bytes[end-3],bytes[end-2]))end-=4;
        if(end)extensions[snap.inactiveRow]={bytes:Array.from(bytes.subarray(0,end))};
    }
    // Map row 20 and status row 0 share terminal row 21 in this layout.
    if (i.wc2_statuslines===3 && !t.clipping
        && !(env.implicitOverlapRow && env.positionInputOffset?.()===0)) {
        const at=env.requireGlobal('nomux_buf')+overlapOffset;
        extensions[snap.overlapRow]={bytes:Array.from(env.memory.HEAPU8.subarray(at,at+320))};
    }
    if (mapTty) extensions[snap.ttyMap]=mapTty;
    if(displayOptions.statusHighlightTurns && displayOptions.statusHighlightRules)captureStatusHighlights(G.gb,extensions);
    const gold=status[botl.BL_GOLD].rawval.a_long;
    if (gold!==env.invoke('money_cnt', G.gi.invent?.address??0)) extensions[snap.displayedGold]={current:String(gold)};
    if (power!==G.u.uen) extensions[snap.displayedPower]={current:power};
    return {format:'nethack-livesnap-presentation-1',schemaVersion:1,partId:'presentation',
        ...Object.keys(extensions).length && {extensions},
        terminal:{columns:display.cols,rows:display.rows},messageWindow,drawnGlyphs,displayOptions,
        ...Object.keys(mapWindow).length&&{mapWindow},...storedTime!==G.svm.moves&&{statusTimeShown:String(storedTime)}};
}

export function transferDisplayFlags(env,i,presentation,writing){
    const {displayOptions:d={}, mapWindow:map={}, extensions={}}=presentation??{};
    const {customcolors,customsymbols}=i;
    scalars(i,d,displayFlags,writing);
    // The launch glyph map can still hold overrides from the original configuration.
    if(i.customcolors!==customcolors)env.invoke('reset_customcolors');
    if(i.customsymbols!==customsymbols)env.invoke('reset_customsymbols');
    scalars(i,map,mapFlags,writing);
    const heading=i.menu_headings, {color,attr}=heading;
    transferChoices(writing,displayProperties,d,[
        [env.globals.gc,'statusConditionSort','condmenu_sortorder'],
        [i,'menuObjectSymbols','menuobjsyms'],
        [heading,'menuHeadingColor','color',colorCodes],
        [heading,'menuHeadingAttribute','attr',attrCodes],
        [i,'persistentInventoryMode','perminv_mode',[0,1,2,5,6,8]],
        [i,'statusLines','wc2_statuslines',[2,3]]
    ]);
    transferChoices(writing,mapProperties,map,[
        [i,'coordinateDisplay','getpos_coords','nmcfs'],
        [i,'locationFilter','getloc_filter'],
        [i,'petHighlightAttribute','wc2_petattr',attrCodes]
    ]);
    transferStatusOptions(env,d,writing,extensions);
    if(writing && (heading.color!==color || heading.attr!==attr))
        env.invoke('adjust_menu_promptstyle',tty(env).WIN_INVEN,heading.address);
    transferMenuOptions(env,d,writing,extensions);
    if(writing)i.hilite_delta=BigInt(d.statusHighlightTurns??0);
    else if(i.hilite_delta)d.statusHighlightTurns=Number(i.hilite_delta);
}

export function writePresentation(env, presentation, global, turn) {
    const G=env.globals, owner=nativeStateFor(env), m=env.memory;
    const t=tty(env), w=messageWindowOf(t), display=t.ttyDisplay, h=global.history;
    const {extensions:extra={}, messageWindow={}, statusTimeShown, displayOptions:d={}, drawnGlyphs:drawn}=presentation??{};
    if (Object.hasOwn(extra,snap.moreKey)) {
        const key=extra[snap.moreKey]?.key;
        if (!Number.isInteger(key) || key < -128 || key > 127) invalid('More key');
        display.dismiss_more=key;
    }
    const lines=messageWindow.currentMessages??[];
    const visible=lines.join('\n').replace(/ +(?=\n|$)/g,'');
    function historyBytes(text, key, extension = snap.messageBytes) {
        if(text.includes('\0'))invalidState('NUL in history text');
        const raw=global.extensions?.[extension]?.[key];
        return raw ? String.fromCharCode(...raw) : historySpelling(env,G,text,extension,key==='pendingMessage'?visible:null);
    }
    writeWishHistory(env,(h.wishHistory??[]).map((text,i)=>historyBytes(text,i,snap.wishBytes)));
    transferHistoryFields(env,G,h,true,turn);
    m.HEAPU8[env.requireGlobal('pager.whatDoesIntroShown')]=Number(h.whatDoesIntroShown ?? false);
    const cap=Number(w.rows), ring=h.messages??[];
    if (!lines.length && messageWindow.requiresAcknowledgement)
        invalidState('acknowledgement without a visible message');
    if (visible.includes('\0')) invalidState('NUL in tty message');
    if(ring.length>cap)throw Error('Message history exceeds tty capacity');
    if (h.oldestAtNextWrite ? !ring.length : ring.length === cap)
        invalidState('message history replacement flag');
    const {messageRecallOffset:recall=0}=h;
    if(!Number.isSafeInteger(recall)||recall<0||recall>ring.length)throw Error('Invalid message recall offset');
    // Ctrl-P tests the pointer, so only committed entries (even empty ones) get a slot.
    const storage=owner.toplHistory, data=Number(w.data), lengths=Number(w.datlen);
    storage.moves.length=0;
    m.memset(data,0,8*cap);
    m.memset(lengths,0,2*cap);
    // When the next write replaces the oldest entry, that entry sits at
    // the cursor followed by the unused slots, then the remaining history.
    // An insurance checkpoint fills the next slot without advancing it.
    // For a full ring, keep the newest entry at zero: combination recall
    // tests adjacency by subtraction without wrapping.
    let cursor=ring.length===cap ? 1%cap : ring.length-Number(!!h.oldestAtNextWrite);
    if (Object.hasOwn(extra,snap.recall)) {
        const state=extra[snap.recall], wrap=state?.messagesUntilWrap;
        if (!Number.isInteger(wrap) || wrap<0 || wrap>=cap || ring.length!==cap || Object.keys(state).length!==1)
            invalidState('combination message recall');
        cursor=(cap-wrap)%cap;
    }
    const i=G.iflags;
    G.gl.last_hider=h.lastHidingMonster?Number(h.lastHidingMonster.slice(8)):0;
    (d.warningCodePoints??warningDefaults).forEach((value,n)=>{G.gw.warnsyms[n]=value;});
    const call=env.invoke;
    const rogue=G.svd.dungeon_topology.d_rogue_level, uz=G.u.uz;
    const activeSet=Number(!!(rogue.dnum || rogue.dlevel) && uz.dnum===rogue.dnum && uz.dlevel===rogue.dlevel);
    if(transferSymbolOptions(env,d,true) || G.gc.currentgraphics!==activeSet){
        call('assign_graphics',activeSet);
        call('check_gold_symbol');
    }
    // reglyph_darkroom also rewrites remembered tiles, which already came from the save.
    const {S_darkroom,S_room,SYM_OFF_X,SYM_NOTHING}=layouts.symbols, symbols=G.gs.showsyms;
    symbols[S_darkroom]=symbols[global.gameplayFlags.darkRoom && i.wc_color ? S_room : SYM_OFF_X+SYM_NOTHING];
    for(const [i,entry] of ring.entries()){
        const slot=h.oldestAtNextWrite&&i===0?cursor:(cursor+cap-ring.length+i)%cap;
        const text=historyBytes(entry.text,'messages:'+i), bytes=text.length+1, addr=storage.slot(slot,bytes);
        m.writeString(addr,text);
        env.transport.storePointer(data+8*slot,addr);
        m.view.setInt16(lengths+2*slot,bytes,true);
        storage.moves[slot]=entry.move??null;
    }
    w.maxrow=BigInt(cursor);
    // A negative distance distinguishes the oldest entry at the write slot from the live line.
    w.maxcol=BigInt(h.oldestAtNextWrite && recall===ring.length ? -recall : (cursor-recall+cap)%cap);
    for(const [buffer,key,text] of [[G.gt.toplines,'pendingMessage',h.pendingMessage?.text],
        [G.gp.prevmsg,'repeatSuppressionMessage',h.repeatSuppressionMessage]]){
        writeCString(m,buffer,historyBytes(text??'',key),key);
    }
    storage.pending=h.pendingMessage;
    if(h.versionInformationInitialized)env.invoke('get_lua_version');
    owner.chronicle.length=0;
    for(const [i,e] of (h.gameLog??[]).entries()){
        const flags=BigInt(enumMask('gameLogAttribute',e.attributes));
        owner.chronicle.push({turn:BigInt(e.move),text:historyBytes(e.text,'gameLog:'+i),flags});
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
            m.view.setInt16(env.requireGlobal('display.'+view+'.lastx'),hero.position[0],true);
            m.view.setInt16(env.requireGlobal('display.'+view+'.lasty'),hero.position[1],true);
        }
        transferDrawn(env,G,drawn);
    }
    call('flush_screen',1);
    // A redraw can rotate the status buffers without calculating the percentage twice.
    const stats=G.gb.blstats;
    for(const index of [botl.BL_HP,botl.BL_ENE,botl.BL_EXP]){
        const a=stats[0][index], b=stats[1][index];
        a.percent_value=b.percent_value=a.percent_value || b.percent_value;
    }
    // Restore visible map cells before message and status rows can cover them.
    const shadow=env.requireGlobal('nomux_buf');
    for (const {row,col,ch,fg,attr,decgfx} of extra[snap.ttyMap]?.cells??[])
        m.HEAPU8.set([ch,fg,attr,decgfx],shadow+4*(row*80+col));
    if(statusTimeShown!=null){
        const svm=G.svm,gu=G.gu,moves=svm.moves,update=gu.update_all;
        try {
            gu.update_all=1;svm.moves=BigInt(statusTimeShown);
            call('timebot');
        } finally {svm.moves=moves;gu.update_all=update;}
    }
    if (Object.hasOwn(extra,snap.statusHighlights))
        restoreStatusHighlights(env,G,extra[snap.statusHighlights]);
    call('tty_clear_nhwindow',t.WIN_MESSAGE);
    w.curx=w.cury=0n;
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
    if(row)m.HEAPU8.set(row.bytes,shadow);
    const overlap=extra[snap.overlapRow];
    if(overlap)m.HEAPU8.set(overlap.bytes,shadow+overlapOffset);
}
