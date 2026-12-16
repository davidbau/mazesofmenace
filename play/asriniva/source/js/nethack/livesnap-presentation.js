import { defsyms } from '../ported/drawing.js';
import { createNativeRecordViews } from './native/record-views.js';
import { nativeStateFor } from './native/state-bridge.js';
import { enumKey, enumIndex, enums, gameGlobals, decodeNativeText, encodeNativeText } from './livesnap-state.js';
import { readWishHistory, writeWishHistory } from './zap.js';
import layouts from '../wasm/tu-layouts.json' with {type:'json'};
import { optionLines } from './livesnap-options.js';
import { patternSpellings, savePattern, transferMenuOptions } from './livesnap-menu-options.js';
import { prepareSymbolSet, transferSymbolOptions } from './livesnap-symbol-options.js';
import { descriptionDrawing } from './map-descriptions.js';
import { glyphRecord, glyphNumber } from './livesnap-glyph.js';
import { DEC_TO_UNICODE } from '../dec-graphics.js';

const decBytes=new Map(Object.entries(DEC_TO_UNICODE).map(([byte,glyph])=>[glyph,byte]));
const decRuns=new RegExp('(['+[...decBytes.keys()].join('')+']+)','u');
const messageKinds=['none','one item here','tower of flame','caught in explosion','enveloped in gas','object glows',
    'object name only','okay do not die','back on ground','growl','hide under','monster removes item','not a specific message'];
const displayFlags={useColor:['wc_color',true],useInverse:['wc_inverse',true],customColors:['customcolors',true],
    customSymbols:['customsymbols',true],hitPointBar:['wc2_hitpointbar',false],persistentInventory:['perm_invent',false],
    menuOverlay:['menu_overlay',true],useMenuColor:['use_menu_color',false],topScoresWindow:['toptenwin',false]};
const mapFlags={highlightPets:['wc_hilite_pet',false],highlightObjectPiles:['hilite_pile',false],
    useLocationMenus:['getloc_usemenu',false],skipSimilarTerrain:['getloc_moveskip',false]};
const coordStyles={'n':'none','m':'map','c':'compass','f':'full compass','s':'screen'};
const attrs=['none','bold','dim','italic','underline','blink',null,'inverse'];
const inventoryModes=['none','all except gold','full including gold',null,null,'all except gold with unused letters',
    'full including gold with unused letters',null,'items in use'];
const warningDefaults=[48,49,50,51,52,53];
function optionFlags(i,wire,flags,writing){
    for(const [key,[field,def]] of Object.entries(flags)){
        if(writing)i[field]=Number(wire[key]??def);
        else if(Boolean(i[field])!==def)wire[key]=Boolean(i[field]);
    }
}

export const statusRuleBytesExtension='org.nethack.status-rule-bytes';
export const literalStatusExtension='org.nethack.status-literals';
const ambiguousText=/^(?:weapon|armor|terrain|dungeon-level|version)\/(?:always|changed|up|down|[^/]*\/.*)\/[^/]+$/i;
function transferStatusOptions(env, display, writing, extensions) {
    const G=gameGlobals(env), gc=G('gc'), tests=env.requireGlobal('condtests');
    const views=createNativeRecordViews(env), type='struct condtests_t', size=env.ctypes.size(type);
    if(writing)gc.condmenu_sortorder=Number(display.statusConditionSort==='ranking');
    else if(gc.condmenu_sortorder)display.statusConditionSort='ranking';
    const enabled=[];
    let changed=false;
    for(let n=0;n<layouts.botl.CONDITION_COUNT;n++){
        const row=views.record(type,tests+n*size), key=env.memory.readString(row.useroption);
        if(writing){
            const chosen=display.statusConditions?display.statusConditions.includes(key):!!row.opt;
            if(chosen!==!!row.enabled){
                const choice=env.ctypes.locate(type,row.address,'choice').at;
                env.resolve('condopt')(n,choice,Number(!chosen));
            }
        }else{
            if(row.enabled)enabled.push(key);
            if(!!row.enabled!==!!row.opt)changed=true;
        }
    }
    if(writing){
        env.resolve('clear_status_hilites')();
        for(let n=0;n<gc.cond_hilites.length;n++)gc.cond_hilites[n]=0n;
        const rules=display.statusHighlightRules??[], spellings=patternSpellings(rules,extensions,statusRuleBytesExtension,null);
        const literals=extensions?.[literalStatusExtension]?.indices;
        if(extensions && Object.hasOwn(extensions,literalStatusExtension) && (!Array.isArray(literals)
            || !literals.length || literals.some((i,n)=>!Number.isInteger(i) || i<=(literals[n-1]??-1) || !ambiguousText.test(rules[i]))))
            throw Error('Invalid status literal');
        for(const [index,rule] of rules.entries()){
            // The writer coalesces conditions, but botl.c splitsubfields accepts only 15 at once.
            const text=spellings?.get(index)??encodeNativeText(rule);
            const group=/^condition\/([^/]+)\/([^/]+)$/.exec(text);
            const parts=group ? group[1].split('+').map(key=>'condition/'+key+'/'+group[2]) : [text];
            for(const part of parts)
                if(!env.resolve('parse_status_hl1')(env.services.literal(part),literals?.includes(index)?3:2))throw Error('Invalid status highlight '+rule);
        }
    }else{
        if(changed)display.statusConditions=enabled;
        const prefix='OPTIONS=hilite_status: ';
        for(const line of optionLines(env,'count_status_hilites','all_options_statushilites')){
            if(!line.startsWith(prefix))throw Error('Unexpected status highlight '+line);
            const rules=display.statusHighlightRules??=[];
            rules.push(savePattern(line.slice(prefix.length),extensions,statusRuleBytesExtension,rules.length));
        }
        // Match status_hilite_linestr_gather order. Grouped conditions follow all field rules.
        const rules=display.statusHighlightRules;
        if(rules?.some(rule=>ambiguousText.test(rule))){
            let index=0;
            for(const field of G('gb').blstats[0])
                for(let r=field.thresholds;r;r=r.next,index++)
                    if(r.behavior===layouts.botl.BL_TH_TEXTMATCH && ambiguousText.test(rules[index]))
                        (extensions[literalStatusExtension]??={indices:[]}).indices.push(index);
        }
    }
}

function tty(env) {
    const V=createNativeRecordViews(env), m=env.memory, addr=name=>env.requireGlobal(name);
    const pointer=p=>Number(m.view.getBigUint64(p,true));
    const id=m.view.getInt32(addr('WIN_MESSAGE'),true);
    const window=V.record('struct WinDesc',pointer(addr('wins')+id*8));
    const display=V.record('struct DisplayDesc',pointer(addr('ttyDisplay')));
    return {window,display,pointer};
}

export function messageHistoryWriteSlot(env) {
    return Number(tty(env).window.maxrow);
}

// g_pututf8 writes to the tty without updating the recorder's four-byte cell.
export function captureUtf8Shadow(env) {
    const G = gameGlobals(env);
    if (G('gs').symset[G('gc').currentgraphics].handling !== layouts.wintty.H_UTF8) return;
    const at = env.requireGlobal('nomux_buf');
    return env.memory.HEAPU8.slice(at, at + 24 * 80 * 4);
}

const clipBounds = ['clipx','clipy','clipxmax','clipymax'];
export const mapTtyExtension = 'org.nethack.tty-map';
export function initialThreeLineClip(heroY) {
    const clipy=Number(heroY>=19);
    return {clipx:0,clipy,clipxmax:80,clipymax:clipy+20};
}

export function captureMapClip(env) {
    if (env.memory.HEAPU8[env.requireGlobal('clipping')])
        return Object.fromEntries(clipBounds.map(name => [name,env.memory.view.getInt32(env.requireGlobal(name),true)]));
}

export function restoreUtf8Shadow(env, bytes, cells) {
    const sparse = !bytes && new Map(cells.map(({row,col,ch,fg,attr,decgfx}) => [row*80+col,[ch,fg,attr,decgfx]]));
    const at = env.requireGlobal('nomux_buf');
    return ({curx, cury}) => {
        if (curx < 0 || curx >= 80 || cury < 0 || cury >= 24) return;
        const offset = (cury * 80 + curx) * 4;
        const cell = bytes ? bytes.subarray(offset, offset + 4) : sparse.get(cury*80+curx);
        if (cell) env.memory.HEAPU8.set(cell, at + offset);
    };
}

export const overlapRowExtension = 'org.nethack.tty-overlapping-status-row';
const overlapOffset=21*80*4;
export const moreKeyExtension = 'org.nethack.tty-more-key';
export const combinationRecallExtension = 'org.nethack.tty-combination-recall';
export const inactiveMessageRowExtension = 'org.nethack.tty-inactive-message-row';
export const statusHighlightsExtension = 'org.nethack.tty-status-highlights';
export const displayedGoldExtension = 'org.nethack.tty-displayed-gold';
export const displayedPowerExtension = 'org.nethack.tty-displayed-power';

// A menu edit can leave a matching rule pending until the next field update.
// A redraw can also select a different percentage rule after a temporary one.
function retainSelection(field, unselected) {
    for (let r=field.thresholds;r;r=r.next)
        if (r.behavior!==layouts.botl.BL_TH_UPDOWN) return unselected || !!field.thresholds.next;
    return false;
}

function captureStatusHighlights(env) {
    const gb=gameGlobals(env)('gb'), fields=[];
    for (let index=0;index<layouts.botl.MAXBLSTATS;index++) {
        const field=gb.blstats[0][index], rule=field.hilite_rule;
        const temporary=rule && rule.behavior===layouts.botl.BL_TH_UPDOWN;
        if (temporary || retainSelection(field,!rule)) {
            // The parser uses LT_VALUE for rules without a comparison, the menu leaves zero.
            const relation=rule && (rule.behavior===layouts.botl.BL_TH_ALWAYS_HILITE
                || rule.behavior===layouts.botl.BL_TH_CRITICALHP) ? layouts.botl.LT_VALUE : rule?.rel ?? null;
            fields.push({index, relation, color:rule ? rule.coloridx : layouts.botl.NO_COLOR,
                ...!temporary && {behavior:rule ? rule.behavior : null}, time:String(field.time), changed:field.chg});
        }
    }
    if (fields.length) return {moves:fields.some(f=>f.time!=='0') ? String(gb.bl_hilite_moves) : '0',fields};
}

function restoreStatusHighlights(env,G,saved) {
    const gb=G('gb'), current=gb.blstats[G('gn').now_or_before_idx], update=env.resolve('tty_status_update');
    const turn = value => typeof value==='string' && value.length<=20 && /^-?(0|[1-9]\d*)$/.test(value)
        && BigInt.asIntN(64,BigInt(value)).toString()===value;
    if (!turn(saved?.moves) || !Array.isArray(saved.fields) || !saved.fields.length || saved.fields.length>layouts.botl.MAXBLSTATS)
        throw Error('Invalid Livesnap status highlight timers');
    gb.bl_hilite_moves=BigInt(saved.moves);
    let previous=-1;
    for (const {index,relation,color,time,changed,behavior=layouts.botl.BL_TH_UPDOWN} of saved.fields) {
        if (!Number.isInteger(index) || index<=previous || index>=layouts.botl.MAXBLSTATS || !turn(time) || (changed!==0 && changed!==1))
            throw Error('Invalid Livesnap status highlight field');
        previous=index;
        const source=gb.blstats[0][index];
        if (behavior!==layouts.botl.BL_TH_UPDOWN && !retainSelection(source,behavior===null)) throw Error('Unexpected status highlight selection');
        let rule=source.thresholds;
        while (rule && !(rule.behavior===behavior && rule.rel===relation && rule.coloridx===color))
            rule=rule.next;
        if (!rule && !(behavior===null && relation===null && color===layouts.botl.NO_COLOR))
            throw Error('Missing status highlight rule');
        for (const bank of [0,1]) {
            const field=gb.blstats[bank][index];
            field.hilite_rule=rule;
            field.time=BigInt(time);
            field.chg=changed;
        }
        const field=current[index];
        if (!G('gv').valset[index]) env.resolve('anything_to_s')(field.val,field.a.address,field.anytype);
        update(index,field.val,0,field.percent_value,color,0);
    }
    update(layouts.botl.BL_FLUSH,0,0,0,0,0);
}

export const messageBytesExtension = 'org.nethack.message-history-bytes';
export const wishBytesExtension = 'org.nethack.wish-history-bytes';

// allmain copies the byte-limited plname into the greeting and first log entry.
function historySpelling(env,G,text,extension,line) {
    const bytes=encodeNativeText(text);
    if(extension!==messageBytesExtension || !text.includes('\uFFFD'))return bytes;
    // Farlook prefixes its description with a single tty byte and eight spaces.
    if(text.startsWith('\uFFFD        ')){
        const shown=line?.slice(1)===text.slice(1) ? decBytes.get(line[0]) : undefined;
        let symbol=shown && (shown.charCodeAt(0)|128);
        if(!symbol){
            // pager.c lists the monster interior first when a map glyph doubles as a swallow symbol.
            const body=text.slice(9), terrain=body.replace(/^the interior of a monster or /,'');
            const first=terrain.split(/ or | \(|\n/,1)[0].replace(/^(?:an?|the) /,'');
            const symbols=G('gs').showsyms, {S_sw_tl,S_sw_br}=layouts.pager;
            const interior=body!==terrain && Array.from(symbols).slice(S_sw_tl,S_sw_br+1);
            for(const [i,row] of defsyms.entries())if(first && first===row.explanation){
                const ch=symbols[i];
                if(interior && !interior.includes(ch))continue;
                if(symbol!=null && symbol!==ch)return bytes;
                symbol=ch;
            }
        }
        if(symbol>=128 && symbol<=255)return String.fromCharCode(symbol)+encodeNativeText(text.slice(1));
    }
    const raw=env.memory.readString(G('svp').plname.address), name=decodeNativeText(raw);
    if(name.endsWith('\uFFFD') && (text.includes(' '+name+', welcome to NetHack!')
        || (text.startsWith(name+' the ') && text.endsWith(' entered the dungeon'))))
        return bytes.replace(encodeNativeText(name),()=>raw);
    return bytes;
}

export function readHistory(env, extensions = {}, screen) {
    const G=gameGlobals(env), owner=nativeStateFor(env), {window:w,pointer,display}=tty(env);
    const moves=owner.toplHistory.moves, capacity=Number(w.rows), cursor=Number(w.maxrow);
    function historyText(bytes, key, extension = messageBytesExtension) {
        const text=decodeNativeText(bytes);
        if(text.includes('\uFFFD') && historySpelling(env,G,text,extension,
            key==='pendingMessage' && display.toplin && !w.cury ? screen?.cells[0].map(c=>c.ch).join('').replace(/ +$/,'') : null)!==bytes)
            (extensions[extension]??={})[key]=Array.from(bytes,ch=>ch.charCodeAt(0));
        return text;
    }
    const messages=[], data=Number(w.data);
    let oldest;
    for(let i=0;i<capacity;i++) {
        const slot=(cursor+i)%capacity, addr=pointer(data+8*slot);
        if(!addr) continue;
        const move=moves[slot], text=historyText(env.memory.readString(addr),'messages:'+messages.length);
        if(text || move!==undefined){
            oldest??=slot;
            messages.push({text,...move!=null&&{move}});
        }
    }
    const out={messages,gameLog:owner.chronicle.map((entry,i)=>({
        move:String(entry.turn),text:historyText(entry.text,'gameLog:'+i),
        ...(entry.flags && {attributes:enums.gameLogAttribute.filter(a=>BigInt(a.cValue)&entry.flags).map(a=>a.key)})
    }))};
    const wishes=readWishHistory(env);
    if(wishes.length)out.wishHistory=wishes.map((bytes,i)=>historyText(bytes,i,wishBytesExtension));
    const weaponMove=env.enableMthrowu().context.do_not_annoy, siegeMove=env.enableMonsterLifecycle().siegeMessageMove.value;
    if(weaponMove)out.returningWeaponMessageCooldownMove=String(weaponMove);
    if(siegeMove)out.elementalSiegeMessageCooldownMove=String(siegeMove);
    if(env.lastCannibalismCheckMove.value)out.lastCannibalismCheckMove=String(env.lastCannibalismCheckMove.value);
    if(env.memory.HEAPU8[G('gl').lua_ver.address])out.versionInformationInitialized=true;
    if(env.memory.HEAPU8[env.requireGlobal('pager.whatDoesIntroShown')])out.whatDoesIntroShown=true;
    if(oldest===cursor)out.oldestAtNextWrite=true;
    const recall=Number(w.maxcol), offset=recall<0 ? -recall : (cursor-recall+capacity)%capacity;
    if(offset)out.messageRecallOffset=Math.min(offset,messages.length);
    const text=env.memory.readString(G('gt').toplines.address), {pending}=owner.toplHistory;
    if(text)out.pendingMessage={text:historyText(text,'pendingMessage'),...pending?.move!=null&&{move:pending.move}};
    else if(pending?.text==='')out.pendingMessage=pending;
    const prev=env.memory.readString(G('gp').prevmsg.address);
    if(prev)out.repeatSuppressionMessage=historyText(prev,'repeatSuppressionMessage');
    const i=G('iflags','struct instance_flags');
    if(i.last_msg)out.lastMessageKind=messageKinds[i.last_msg];
    if(i.prev_decor)out.lastMentionedDecor=enumKey('terrain',i.prev_decor);
    if(G('gl').last_hider)out.lastHidingMonster='monster:'+G('gl').last_hider;
    if(G('gs').simple_options_help)out.simpleOptionsHelpEnabled=true;
    if(env.enableUhitm().context.cleave_clockwise)out.nextCleaverSweepDirection='clockwise';
    const hints=G('ga');
    if(hints.A_first_hint)out.autoSelectHintWithoutConfirmationCount=hints.A_first_hint;
    if(hints.A_second_hint)out.autoSelectHintWithConfirmationCount=hints.A_second_hint;
    if(G('gw').warn_obj_cnt)out.warningArtifactVisibleMonsterCount=G('gw').warn_obj_cnt;
    return out;
}

function captureMapTty(env, G, display, window, firstGlyph, stride) {
    let viewport=captureMapClip(env);
    const cells=[];
    const utf8=G('gs').symset[G('gc').currentgraphics].handling===layouts.wintty.H_UTF8 &&
        (G('tty_procs','struct window_procs').wincap2 & BigInt(layouts.wintty.WC2_U_UTF8STR));
    {
        const flags=G('iflags','struct instance_flags');
        const petAttr=flags.wc_hilite_pet ? ([0,2,0,0,4,0,0,1][flags.wc2_petattr]??0) : 0;
        const view=env.memory.view, wins=env.requireGlobal('wins');
        const id=view.getInt32(env.requireGlobal('WIN_MAP'),true);
        const {offx,offy}=createNativeRecordViews(env).record('struct WinDesc',Number(view.getBigUint64(wins+id*8,true)));
        const {clipx,clipy,clipxmax,clipymax}=viewport??{clipx:0,clipy:0,clipxmax:80,clipymax:21};
        const L=layouts.wintty, unicode=L.offset_struct_glyphinfo_gm+L.offset_struct_glyph_map_entry_u;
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
            if ((!ch || ch===32) && (fg===7 || !fg) && !attr) continue;
            if (descriptionDrawing(env,x,y,glyph)?.ch!=null) continue;
            cells.push({row,col,ch:ch||32,fg,attr,decgfx});
        }
    }
    // Preserve a stock save's omitted bounds at its load boundary. After input,
    // encode the actual viewport identically on uninterrupted and reloaded paths.
    if (viewport && env.implicitThreeLineClip && env.positionInputOffset?.()===0 && !cells.length) {
        const initial=initialThreeLineClip(G('u','struct you').uy);
        if (clipBounds.every(key=>viewport[key]===initial[key])) viewport=undefined;
    }
    if (viewport || cells.length) return {...viewport&&{viewport},...cells.length&&{cells}};
}

export function readPresentation(env,history,screen) {
    const G=gameGlobals(env),{display,window}=tty(env), gb=G('gg').gbuf, map=G('svl').level.locations;
    const drawnGlyphs=[];
    const displayed=env.ctypes.fieldAddress('struct glyphinfo',gb[0][0].glyphinfo.address,'glyph');
    const remembered=env.ctypes.fieldAddress('struct rm',map[0][0].address,'glyph');
    const displayStride=env.ctypes.size('gbuf_entry'), mapStride=env.ctypes.size('struct rm'), view=env.memory.view;
    for(let y=0;y<21;y++)for(let x=1;x<80;x++){
        const glyph=view.getInt32(displayed+(y*80+x)*displayStride,true);
        if(glyph!==view.getInt32(remembered+(x*21+y)*mapStride,true))drawnGlyphs.push({x,y,glyph:glyphRecord(glyph)});
    }
    const messageWindow={};
    if(history.pendingMessage)messageWindow.stagedMessages=[history.pendingMessage.text];
    if(display.toplin){
        messageWindow.currentMessages=screen?.cells?
            [screen.cells.slice(0,Number(window.cury)+1).map(row=>row.map(cell=>cell.ch).join('').replace(/ +$/,'')).join('\n')]:
            messageWindow.stagedMessages?.slice()??[];
        if(display.toplin===1 && messageWindow.currentMessages.length)messageWindow.requiresAcknowledgement=true;
    }
    const displayOptions={},mapWindow={},i=G('iflags','struct instance_flags');
    optionFlags(i,displayOptions,displayFlags,false);
    if(i.perminv_mode)displayOptions.persistentInventoryMode=inventoryModes[i.perminv_mode];
    const warnings=warningDefaults.map((_,n)=>G('gw').warnsyms[n]);
    if(warnings.some((value,n)=>value!==warningDefaults[n]))displayOptions.warningCodePoints=warnings;
    optionFlags(i,mapWindow,mapFlags,false);
    if(i.getpos_coords!==110)mapWindow.coordinateDisplay=coordStyles[String.fromCharCode(i.getpos_coords)];
    if(i.getloc_filter)mapWindow.locationFilter=['none','view','area'][i.getloc_filter];
    if(i.wc2_petattr!==7)mapWindow.petHighlightAttribute=attrs[i.wc2_petattr];
    if(i.wc2_statuslines===3)displayOptions.statusLines='three';
    const extensions={};
    if (display.dismiss_more) extensions[moreKeyExtension]={key:display.dismiss_more};
    const capacity=Number(window.rows), cursor=Number(window.maxrow);
    if (history.messages.length===capacity && cursor!==1%capacity)
        extensions[combinationRecallExtension]={messagesUntilWrap:(capacity-cursor)%capacity};
    transferStatusOptions(env,displayOptions,false,extensions);
    transferMenuOptions(env,displayOptions,false,extensions);
    if(i.hilite_delta)displayOptions.statusHighlightTurns=Number(i.hilite_delta);
    const idx=G('gn').now_or_before_idx;
    const storedTime=G('flags','struct flag').time?G('gb').blstats[idx][16].a.a_long:G('svm').moves;
    const names=G('gs').symset;
    if(names[0].name)displayOptions.primarySymbolSet=env.memory.readString(names[0].name);
    if(names[1].name)displayOptions.rogueSymbolSet=env.memory.readString(names[1].name);
    transferSymbolOptions(env,displayOptions,false);
    const highlights=displayOptions.statusHighlightTurns && captureStatusHighlights(env);
    const power=G('gb').blstats[idx][layouts.botl.BL_ENE].rawval.a_int;
    const mapTty=captureMapTty(env,G,display,window,gb[0][0].glyphinfo.address,displayStride);
    if (!display.toplin) {
        const at=env.requireGlobal('nomux_buf'), bytes=env.memory.HEAPU8.subarray(at,at+80*4);
        // A tty menu can leave part of row zero visible after the logical message was cleared.
        let end=bytes.length;
        while(end && (!bytes[end-4] || bytes[end-4]===32) && (!bytes[end-3] || bytes[end-3]===7) && !bytes[end-2])end-=4;
        if(end)extensions[inactiveMessageRowExtension]={bytes:Array.from(bytes.subarray(0,end))};
    }
    // Map row 20 and status row 0 share terminal row 21 in this layout.
    if (i.wc2_statuslines===3 && !env.memory.HEAPU8[env.requireGlobal('clipping')]
        && !(env.implicitOverlapRow && env.positionInputOffset?.()===0)) {
        const at=env.requireGlobal('nomux_buf')+overlapOffset;
        extensions[overlapRowExtension]={bytes:Array.from(env.memory.HEAPU8.subarray(at,at+320))};
    }
    if (mapTty) extensions[mapTtyExtension]=mapTty;
    if (highlights) extensions[statusHighlightsExtension]=highlights;
    const gold=G('gb').blstats[idx][layouts.botl.BL_GOLD].rawval.a_long;
    if (gold!==env.resolve('money_cnt')(G('gi').invent?.address??0)) extensions[displayedGoldExtension]={current:String(gold)};
    if (power!==G('u','struct you').uen) extensions[displayedPowerExtension]={current:power};
    return {format:'nethack-livesnap-presentation-1',schemaVersion:1,partId:'presentation',
        ...Object.keys(extensions).length && {extensions},
        terminal:{columns:display.cols,rows:display.rows},messageWindow,drawnGlyphs,displayOptions,
        ...Object.keys(mapWindow).length&&{mapWindow},...storedTime!==G('svm').moves&&{statusTimeShown:String(storedTime)}};
}

// Restore display preferences before identifying changes made through the options menu.
export function writeDisplayFlags(env,i,presentation) {
    const d=presentation?.displayOptions??{},map=presentation?.mapWindow??{};
    i.perminv_mode=inventoryModes.indexOf(d.persistentInventoryMode??'none');
    optionFlags(i,d,displayFlags,true);
    optionFlags(i,map,mapFlags,true);
    const style=map.coordinateDisplay??'none';
    i.getpos_coords=Object.entries(coordStyles).find(([,key])=>key===style)[0].charCodeAt(0);
    i.wc2_petattr=attrs.indexOf(map.petHighlightAttribute??'inverse');
    i.wc2_statuslines=d.statusLines==='three'?3:2;
    transferStatusOptions(env,d,true,presentation?.extensions);
    transferMenuOptions(env,d,true,presentation?.extensions??{});
    i.hilite_delta=BigInt(d.statusHighlightTurns??0);
}

export function writePresentation(env, presentation, global, writeSlot) {
    const G=gameGlobals(env), owner=nativeStateFor(env), m=env.memory;
    const {window:w,display,pointer}=tty(env), h=global.history;
    const extra=presentation?.extensions;
    if (extra && Object.hasOwn(extra,moreKeyExtension)) {
        const key=extra[moreKeyExtension]?.key;
        if (!Number.isInteger(key) || key < -128 || key > 127) throw TypeError('Invalid Livesnap More key');
        display.dismiss_more=key;
    }
    const lines=presentation?.messageWindow?.currentMessages??[];
    const visible=lines.join('\n').replace(/ +(?=\n|$)/g,'');
    function historyBytes(text, key, extension = messageBytesExtension) {
        if(text.includes('\0'))throw Error('Invalid Livesnap NUL in history text');
        const raw=global.extensions?.[extension]?.[key];
        return raw ? String.fromCharCode(...raw) : historySpelling(env,G,text,extension,key==='pendingMessage'?visible:null);
    }
    writeWishHistory(env,(h.wishHistory??[]).map((text,i)=>historyBytes(text,i,wishBytesExtension)));
    env.enableMthrowu().context.do_not_annoy=BigInt(h.returningWeaponMessageCooldownMove??0);
    env.enableMonsterLifecycle().siegeMessageMove.value=BigInt(h.elementalSiegeMessageCooldownMove??0);
    m.HEAPU8[env.requireGlobal('pager.whatDoesIntroShown')]=Number(h.whatDoesIntroShown ?? false);
    env.enableUhitm().context.cleave_clockwise=Number(h.nextCleaverSweepDirection==='clockwise');
    const hints=G('ga');
    hints.A_first_hint=h.autoSelectHintWithoutConfirmationCount??0;
    hints.A_second_hint=h.autoSelectHintWithConfirmationCount??0;
    env.lastCannibalismCheckMove.value=BigInt(h.lastCannibalismCheckMove??0);
    const cap=Number(w.rows), ring=h.messages??[];
    if (!lines.length && presentation?.messageWindow?.requiresAcknowledgement)
        throw Error('Invalid Livesnap acknowledgement without a visible message');
    if (visible.includes('\0')) throw Error('Invalid Livesnap NUL in tty message');
    if(ring.length>cap)throw Error('Message history exceeds tty capacity');
    if (h.oldestAtNextWrite ? !ring.length : ring.length === cap)
        throw Error('Invalid Livesnap message history replacement flag');
    const {messageRecallOffset:recall=0}=h;
    if(!Number.isSafeInteger(recall)||recall<0||recall>ring.length)throw Error('Invalid message recall offset');
    const storage=owner.toplHistory;
    for(let slot=0;slot<cap;slot++){
        const at=Number(w.data)+8*slot,p=pointer(at);
        if(p)m.view.setUint8(p,0);
        // An imported empty string is still committed. Null means its move is unknown.
        storage.moves[slot]=undefined;
    }
    // When the next write replaces the oldest entry, that entry sits at
    // the cursor followed by the unused slots, then the remaining history.
    // An insurance checkpoint fills the next slot without advancing it.
    // For a full ring, keep the newest entry at zero: combination recall
    // tests adjacency by subtraction without wrapping.
    let cursor=ring.length;
    if(ring.length===cap)cursor=1%cap;
    else if(ring.length && h.oldestAtNextWrite)cursor--;
    if (Object.hasOwn(presentation?.extensions??{},combinationRecallExtension)) {
        const state=presentation.extensions[combinationRecallExtension], wrap=state?.messagesUntilWrap;
        if (!Number.isInteger(wrap) || wrap<0 || wrap>=cap || ring.length!==cap || Object.keys(state).length!==1)
            throw Error('Invalid Livesnap combination message recall');
        cursor=(cap-wrap)%cap;
    }
    if(writeSlot!==undefined){
        if(writeSlot>=cap)throw Error('Message history write slot exceeds tty capacity');
        cursor=writeSlot;
    }
    const i=G('iflags','struct instance_flags');
    i.last_msg=messageKinds.indexOf(h.lastMessageKind??'none');
    i.prev_decor=enumIndex('terrain',h.lastMentionedDecor??'stone');
    G('gl').last_hider=h.lastHidingMonster?Number(h.lastHidingMonster.slice(8)):0;
    G('gs').simple_options_help=Number(!!h.simpleOptionsHelpEnabled);
    G('gw').warn_obj_cnt=h.warningArtifactVisibleMonsterCount??0;
    const d=presentation?.displayOptions??{},map=presentation?.mapWindow??{};
    (d.warningCodePoints??warningDefaults).forEach((value,n)=>{G('gw').warnsyms[n]=value;});
    i.getloc_filter=['none','view','area'].indexOf(map.locationFilter??'none');
    const call=(name,...args)=>env.resolve(name)(...args);
    const rogue=G('svd').dungeon_topology.d_rogue_level, uz=G('u','struct you').uz;
    const activeSet=Number(!!(rogue.dnum || rogue.dlevel) && uz.dnum===rogue.dnum && uz.dlevel===rogue.dlevel);
    let symbolsChanged=false;
    for(const [slot,name] of [d.primarySymbolSet,d.rogueSymbolSet].entries()){
        if(!prepareSymbolSet(env,slot,name))continue;
        if(name){
            if(!call('load_symset',env.services.literal(name),slot))throw Error('Unknown symbol set '+name);
        }else{
            call('clear_symsetentry',slot,1);
            call(slot?'init_rogue_symbols':'init_primary_symbols');
        }
        symbolsChanged=true;
    }
    if(transferSymbolOptions(env,d,true) || symbolsChanged || G('gc').currentgraphics!==activeSet){
        call('assign_graphics',activeSet);
        call('check_gold_symbol');
    }
    // reglyph_darkroom also rewrites remembered tiles, which already came from the save.
    const {S_darkroom,S_room,SYM_OFF_X,SYM_NOTHING}=layouts.symbols, symbols=G('gs').showsyms;
    symbols[S_darkroom]=symbols[global.gameplayFlags.darkRoom && i.wc_color ? S_room : SYM_OFF_X+SYM_NOTHING];
    for(const [i,entry] of ring.entries()){
        const slot=h.oldestAtNextWrite&&i===0?cursor:(cursor+cap-ring.length+i)%cap;
        const text=historyBytes(entry.text,'messages:'+i), bytes=text.length+1, addr=storage.slot(slot,bytes);
        m.writeString(addr,text);
        m.view.setBigUint64(Number(w.data)+8*slot,BigInt(addr),true);
        m.view.setInt16(Number(w.datlen)+2*slot,bytes,true);
        storage.moves[slot]=entry.move??null;
    }
    w.maxrow=BigInt(cursor);
    // A negative distance distinguishes the oldest entry at the write slot from the live line.
    w.maxcol=BigInt(h.oldestAtNextWrite && recall===ring.length ? -recall : (cursor-recall+cap)%cap);
    for(const [buffer,key,text] of [[G('gt').toplines,'pendingMessage',h.pendingMessage?.text],
        [G('gp').prevmsg,'repeatSuppressionMessage',h.repeatSuppressionMessage]]){
        const bytes=historyBytes(text??'',key);
        if(bytes.length>=buffer.length)throw Error('Message exceeds native buffer');
        m.writeString(buffer.address,bytes);
    }
    storage.pending=h.pendingMessage;
    if(h.versionInformationInitialized)env.resolve('get_lua_version')();
    owner.chronicle.splice(0,owner.chronicle.length,...(h.gameLog??[]).map((e,i)=>({
        turn:BigInt(e.move),text:historyBytes(e.text,'gameLog:'+i),flags:(e.attributes??[]).reduce((bits,key)=>bits|BigInt(enums.gameLogAttribute.find(a=>a.key===key).cValue),0n)})));
    if(global.gameplayFlags.terrainStatus)call('classify_terrain');
    call('status_initialize',1); // Reassess fields after restoring options and polymorph.
    const drawn = presentation?.drawnGlyphs;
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
        const overlay=new Map(drawn.map(({x,y,glyph})=>[80*y+x,glyphNumber(glyph)]));
        const locations=G('svl').level.locations;
        for(let y=0;y<21;y++)for(let x=1;x<80;x++)call('show_glyph',x,y,overlay.get(80*y+x)??locations[x][y].glyph);
    }
    call('flush_screen',1);
    // A redraw can rotate the status buffers without calculating the percentage twice.
    const stats=G('gb').blstats;
    for(const index of [layouts.botl.BL_HP,layouts.botl.BL_ENE,layouts.botl.BL_EXP]){
        const a=stats[0][index], b=stats[1][index];
        a.percent_value=b.percent_value=a.percent_value || b.percent_value;
    }
    // Restore visible map cells before message and status rows can cover them.
    for (const {row,col} of presentation?.extensions?.[mapTtyExtension]?.cells??[])
        env.restoreUtf8ShadowCell({cury:row,curx:col});
    if(presentation?.statusTimeShown!=null){
        const shown = BigInt(presentation.statusTimeShown);
        if (BigInt.asIntN(64, shown) !== shown) throw Error('Invalid Livesnap statusTimeShown outside native range');
        const svm=G('svm'),gu=G('gu'),moves=svm.moves,update=gu.update_all;
        try {
            gu.update_all=1;svm.moves=shown;
            call('timebot');
        } finally {svm.moves=moves;gu.update_all=update;}
    }
    if (Object.hasOwn(presentation?.extensions??{},statusHighlightsExtension))
        restoreStatusHighlights(env,G,presentation.extensions[statusHighlightsExtension]);
    const id=m.view.getInt32(env.requireGlobal('WIN_MESSAGE'),true);
    call('tty_clear_nhwindow',id);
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
    display.toplin=!lines.length?0:presentation.messageWindow.requiresAcknowledgement?1:2;
    call('curs_on_u');
    const row=presentation?.extensions?.[inactiveMessageRowExtension];
    if(row)m.HEAPU8.set(row.bytes,env.requireGlobal('nomux_buf'));
    const overlap=presentation?.extensions?.[overlapRowExtension];
    if(overlap)m.HEAPU8.set(overlap.bytes,env.requireGlobal('nomux_buf')+overlapOffset);
}
