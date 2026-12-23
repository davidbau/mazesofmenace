import { playLink, markPlayStatus } from "/assets/play-link.js";
import { lastRunTime } from "/assets/last-run.js";
// Renders ./phase2/data.json, the aggregate leaderboard the Phase II judge
// mirrors there, with the same markup as phase2/site/render.mjs.
const FINALISTS = [
    {
        "owner": "asriniva",
        "repository": "asriniva/teleport-contest",
        "phase1Baseline": "87baf07bb45d5d94efb018ffa5d25d59640a7229"
    },
    {
        "owner": "daoa0601",
        "repository": "daoa0601/teleport-contest",
        "phase1Baseline": "30c119a3fdfc4847c02570ade790cd6100e744aa"
    },
    {
        "owner": "JadenZhou",
        "repository": "JadenZhou/teleport-contest",
        "phase1Baseline": "96ceafcb1a01ecd73f26e31d67e55da5bbe10070"
    },
    {
        "owner": "jon-bell",
        "repository": "jon-bell/teleport-contest-soln",
        "phase1Baseline": "19ab5666b124e041c5d8f32974ae697bc3eb165b"
    },
    {
        "owner": "jrqc",
        "repository": "jrqc/teleport-contest",
        "phase1Baseline": "8e69e35b2b9c4d262c62e4c7070f360c8aeefddc"
    },
    {
        "owner": "lockwo",
        "repository": "lockwo/teleport-contest",
        "phase1Baseline": "5d493445a519bfd5d44eab74eff304d848026f35"
    },
    {
        "owner": "NoahBPeterson",
        "repository": "NoahBPeterson/teleport-contest",
        "phase1Baseline": "748bd548d025462855f717185cad12cb8ab421e5"
    },
    {
        "owner": "richie3366",
        "repository": "richie3366/teleport-contest",
        "phase1Baseline": "89829cd37e62cb44043a2a52db19821d65d1071a"
    },
    {
        "owner": "rohitgandikota",
        "repository": "rohitgandikota/teleport-contest",
        "phase1Baseline": "e036e6c0350a61c5ee04d01756c0f50356e9f2e9"
    },
    {
        "owner": "serteal",
        "repository": "serteal/teleport-contest",
        "phase1Baseline": "f8a96adb7fb406f50104b8a6ce7be8a1cbbf5553"
    },
    {
        "owner": "Teoman21",
        "repository": "Teoman21/teleport-contest",
        "phase1Baseline": "552da2833656157b233e8243a325ae86def01457"
    },
    {
        "owner": "vtjeng",
        "repository": "vtjeng/teleport-contest",
        "phase1Baseline": "1d9090a0b2a217932c32bb0ed9bde36c33c5149b"
    }
];
const escape=value=>String(value).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"})[c]);
const scoreFormat = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 1, maximumFractionDigits: 1, roundingMode: 'floor',
});
const score = value => value == null ? '—' : scoreFormat.format(value);
const date=value=>value?new Date(value).toISOString().slice(0,10):"—";

const graphs = document.getElementById("scatter");

function revisionLink(team) {
    const repo = 'https://github.com/' + team.repository.split('/').map(encodeURIComponent).join('/');
    const base = FINALISTS.find(entry => entry.repository === team.repository)?.phase1Baseline;
    const changed = base && base !== team.commit;
    const path = changed ? `compare/${base}...${team.commit}` : `commit/${team.commit}`;
    const title = changed ? 'View changes since the Phase I checkpoint on GitHub' : 'View this commit on GitHub';
    return `<a href="${escape(repo + '/' + path)}" title="${title}"><code>${escape(team.commit.slice(0,10))}</code></a>`;
}

function scoreTable(rows) {
    // The header spells out the sums: Correctness = Base + Extension +
    // Livesnap + Undo, and Maintainability = Delta + Readability.
    const labels = [['Rank'], ['Team'], ['Total'], ['Correctness', '='], ['Base', '+'], ['Extension', '+'], ['Livesnap', '+'], ['Undo'],
        ['Maintainability', '='], ['Delta', '+'], ['Readability']];
    if (graphs) labels.push(['Progress']);
    return '<div class="table-wrap"><table class="scores" aria-label="Phase II leaderboard"><thead><tr>'
        + labels.map(([label, op]) => `<th scope="col">${label}${op ? `<span class="op" aria-hidden="true">${op}</span>` : ''}</th>`).join('')
        + '</tr></thead><tbody>' + rows + '</tbody></table></div>';
}

// † a cached readability measure: the team's newest result, measured on an
// earlier revision of its code.  ‡ the assumed 50% of a team not yet measured.
function readingMark(team) {
    const latest = team.readability?.latest;
    return latest
        ? `<sup title="Cached readability, measured ${date(latest.measuredAt)} on ${escape(latest.commit.slice(0, 10))}">†</sup>`
        : '<sup title="Assumed readability until the first weekly measurement">‡</sup>';
}

// How each submitted engine is built, from the teams' repositories
// (2026-12-02).  T: machine-translated from the NetHack C, by a C-to-JS
// translator or by compiling the C to WebAssembly.  A: authored as
// JavaScript, function by function.
const APPROACH = {
    serteal: 'T', NoahBPeterson: 'T', Teoman21: 'T', asriniva: 'T', jrqc: 'T',
    vtjeng: 'A', lockwo: 'A', 'jon-bell': 'A', rohitgandikota: 'A',
};
const APPROACH_TITLE = {
    T: 'Translated: the engine is machine-translated from the NetHack C source',
    A: 'Authored: the engine is written as JavaScript, function by function',
};
function approachMark(owner) {
    const kind = APPROACH[owner];
    return kind ? `<sup class="approach" title="${APPROACH_TITLE[kind]}" aria-label="${APPROACH_TITLE[kind]}">${kind}</sup>` : '';
}

// Second lines under the Delta and Readability scores on the full
// leaderboard, like the case counts under the correctness components: the
// change size Delta Efficiency scores, and the reader's accuracy out of 100.
function deltaSize(team) {
    const bytes = team.codeDelta?.status === 'current' ? team.codeDelta.weightedDeltaBytes : null;
    if (!graphs || !Number.isFinite(bytes)) return '';
    return `<small class="case-count" title="Change size scored: bytes added since Phase I, comments stripped">${bytesLabel(bytes)}</small>`;
}
// The reader's correct answers out of its attempts (questions x 4 tries), when
// the board carries them: the current measurement, or the cached one behind a
// provisional total.  Older boards have only the accuracy.
function readingAnswers(team) {
    const rd = team.readability;
    if (!rd) return null;
    if (rd.status === 'current') return rd.answers ?? null;
    return team.maintainability?.status === 'provisional' ? rd.latest?.answers ?? null : null;
}
function readingAccuracy(team, reading) {
    if (!graphs || reading == null) return '';
    const a = readingAnswers(team);
    return a
        ? `<small class="case-count" title="Correct answers out of the reader's attempts (each question 4 times), on the comment-stripped source">${a.correct}/${a.attempts}</small>`
        : `<small class="case-count" title="Reader accuracy on the comment-stripped source">${score(2 * reading)}/100</small>`;
}

function scoreRow(team, rank, detail) {
    const panel = 'detail-' + escape(team.owner);
    const provisional = team.maintainability?.status === 'provisional';
    const correctness = team.correctness;
    const unsubmitted = correctness?.status === 'ineligible' && team.codeDelta?.status === 'pending';
    const cell = (value, marker = '') => `<td>${score(value ?? null)}${marker}</td>`;
    function componentCell(id) {
        const component = correctness?.components.find(c => c.id === id);
        if (!graphs || component?.status !== 'complete') return cell(component?.pointsEarned);
        const unmatched = component.cases - component.passing;
        const label = `${unmatched} of ${component.cases} cases unmatched`;
        return cell(component.pointsEarned, `<small class="case-count" title="${label}" aria-label="${label}">${unmatched}/${component.cases}</small>`);
    }
    const reading = provisional ? team.maintainability.diffReadabilityPoints
        : team.readability?.status === 'current' ? team.readability.score / 2 : null;
    const body = !correctness || unsubmitted
        ? `<td class="status" colspan="9">${unsubmitted ? 'Not yet submitted' : 'Awaiting first score'}</td>`
        : `<td class="total">${score(team.composite)}${provisional ? '<sup title="Provisional total">*</sup>' : ''}</td>`
          + (correctness.score === null ? `<td>${escape(correctness.status === 'ineligible' ? 'N/A' : correctness.status)}</td>` : cell(correctness.score))
          + ['base','extension','livesnap','undo'].map(componentCell).join('')
          + cell(team.maintainability.score)
          + cell(team.codeDelta?.rawPoints, deltaSize(team))
          + cell(reading, (provisional && reading != null ? readingMark(team) : '') + readingAccuracy(team, reading));
    return `<tr><td><span class="rank">${team.rankEligible ? rank : '—'}</span></td>`
        + `<th scope="row"><span class="team-actions"><span class="team-label"><button class="team-name" popovertarget="${panel}" aria-label="Score details for ${escape(team.owner)}">${escape(team.owner)}</button>${approachMark(team.owner)}</span> ${playLink(team.owner)}</span>`
        + `<div class="score-detail" popover id="${panel}"><button class="close-detail" popovertarget="${panel}" popovertargetaction="hide">Close</button>${detail}</div></th>${body}${graphs ? `<td class="spark" data-owner="${escape(team.owner)}"></td>` : ''}</tr>`;
}

function meter(value,label,kind="correctness",max=100){
  if(value===null)return `<span class="missing">${escape(label)} pending</span>`;
  const pct=Math.max(0,Math.min(100,100*value/max));
  return `<span class="meter" role="img" aria-label="${escape(label)} ${score(value)} out of ${max}"><span class="fill ${kind}" style="width:${pct}%"></span><span class="meter-label">${score(value)}${max === 100 ? '' : '/' + max}</span></span>`;
}
function componentGrid(team){
  const list=team.correctness?.components??[];
  if(!list.length)return "<p class=\"muted\">Correctness has not run for this revision.</p>";
  return `<div class="components">${list.map(c=>{const v=c.fraction===null?null:100*c.fraction;
    return `<div class="component"><span>${escape(c.label)}</span>${v===null?"<span class=\"missing\">pending</span>":meter(v,c.label)}<small>${c.passing}/${c.cases} complete cases<br>${score(c.pointsEarned)}/${c.points} points</small></div>`;}).join("")}</div>`;
}
// Delta Efficiency, drawn so the formula explains itself (the judge's
// kit/diff/code-delta.mjs: 50 x min(1, (256 KiB / delta) ** (1/4)), where the
// delta is the comment-stripped, whitespace-normalized bytes added since
// Phase I).  The size bar is the team's delta with the 256 KiB full-credit
// size inside it to scale; the points bar is that ratio after the fourth root.
const FULL_CREDIT_DELTA_BYTES=262144, SIZE_EXPONENT=0.25;
function bytesLabel(n){
  if(n>=1048576)return `${(n/1048576).toFixed(n>=10485760?0:1)} MiB`;
  return `${Math.round(n/1024)} KiB`;
}
// The Delta Efficiency slot of the maintainability row: the size bar (the
// 256 KiB full-credit size drawn inside the team's change, to scale, or the
// change inside 256 KiB) and the formula underneath, size first, points last.
function deltaSlot(cd){
  const delta=cd.weightedDeltaBytes,within=delta<=FULL_CREDIT_DELTA_BYTES,
    ratio=within?1:FULL_CREDIT_DELTA_BYTES/delta,W=340,H=22,
    innerW=Math.max(2,W*(within?delta/FULL_CREDIT_DELTA_BYTES:ratio)),
    points=score(cd.rawPoints);
  const box=`<rect class="dbox" x="0" y="0" width="${W}" height="${H}"/>`,
    fill=`<rect class="dfill" x="0" y="0" width="${innerW.toFixed(1)}" height="${H}"/>`;
  const bar=within
    ?`${box}${fill}<text x="6" y="15">${bytesLabel(delta)}</text><text x="${W-6}" y="15" text-anchor="end">256 KiB</text>`
    :`${box}${fill}<text x="${innerW>70?6:innerW+5}" y="15">256 KiB${innerW>70?"":` (${(ratio*100).toFixed(ratio<0.1?1:0)}%)`}</text><text x="${W-6}" y="15" text-anchor="end">${bytesLabel(delta)}</text>`;
  const formula=within?`${bytesLabel(delta)} ≤ 256 KiB: full credit = ${points} points`
    :`(${bytesLabel(delta)} / 256 KiB)<sup>−¼</sup> × 50 = ${points} points`;
  const about="Size counts the bytes added since the Phase I baseline in engine, adapter, extension and dependency code, with comments stripped and whitespace normalized. Up to 256 KiB earns all 50 points; beyond it, each doubling keeps about 84%.";
  return `<div class="component delta-slot"><span>Delta Efficiency</span>`
    +`<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Change ${bytesLabel(delta)} against the 256 KiB full-credit size, ${points} of 50 points"><title>${about}</title>${bar}</svg>`
    +`<small class="dformula" title="${about}">${formula}</small>`
    +(cd.diffStat?`<small title="Files and lines changed in the judged source since Phase I; informational, not scored">${cd.diffStat.filesChanged} files, +${cd.diffStat.linesAdded}/−${cd.diffStat.linesDeleted}</small>`:"")+`</div>`;
}
// The two maintainability components, beside the four correctness ones:
// Delta Efficiency and Diff Readability, each out of 50.
function maintainabilityGrid(team){
  const cd=team.codeDelta,rd=team.readability,provisional=team.maintainability.status==="provisional",
    assumed=provisional&&rd.latest===null,
    deltaPoints=cd?.status==="current"?cd.rawPoints:null,
    readPoints=rd.status==="current"?0.5*rd.score:provisional?team.maintainability.diffReadabilityPoints:null,
    deltaNote=cd?.status==="current"?`${bytesLabel(cd.weightedDeltaBytes)} change · ${score(deltaPoints)}/50 points`:"pending",
    // Diff Readability, like a correctness component: the bar is the
    // reader's accuracy out of 100, and the note says what was measured and
    // how it becomes points (accuracy / 2).
    accuracy=rd.status==="current"?rd.score:provisional?2*team.maintainability.diffReadabilityPoints:null,
    qa=`<span title="Share of correct answers over 4 tries at each of the benchmark's questions, reading the comment-stripped source">Q&amp;A with comments stripped</span>`,
    answers=readingAnswers(team),
    toPoints=accuracy===null?"":answers?`<br>${answers.correct}/${answers.attempts} = ${score(readPoints)}/50 points`
      :`<br>${score(accuracy)}/100 = ${score(readPoints)}/50 points`,
    readNote=rd.status==="current"?`${date(rd.measuredAt)} ${qa}${toPoints}`
      :assumed?`‡ assumed until the first weekly measurement${toPoints}`
      :provisional?`† cached: ${date(rd.latest.measuredAt)} ${qa} on ${escape(rd.latest.commit.slice(0,10))}, an earlier revision${toPoints}`:"pending";
  const item=(label,value,note)=>`<div class="component"><span>${label}</span>${value===null?"<span class=\"missing\">pending</span>":meter(value,label,"maintainability",50)}<small>${note}</small></div>`;
  return `<div class="components maintainability">${cd?.status==="current"&&Number.isFinite(cd.weightedDeltaBytes)?deltaSlot(cd):item("Delta Efficiency",deltaPoints,deltaNote)}<div class="component"><span>Diff Readability</span>${accuracy===null?"<span class=\"missing\">pending</span>":meter(accuracy,"Diff Readability","maintainability")}<small>${readNote}</small></div></div>`;
}
function row(team,rank,max){
  const provisional=team.maintainability.status==="provisional",assumed=provisional&&team.readability.latest===null,
    reading=team.readability.status==="current"?score(team.readability.score):team.readability.status,
    maint=["current","provisional"].includes(team.maintainability.status)?`${score(team.maintainability.score)}${team.maintainability.capped?" (capped)":""}`:team.maintainability.status,
    notYet=team.correctness.status==="ineligible"&&team.codeDelta?.status==="pending",
    correctness=team.correctness.score===null?(notYet?"not yet submitted":team.correctness.status==="ineligible"?"N/A":team.correctness.status):score(team.correctness.score),
    prior=team.lastFullyEvaluated&&team.composite===null?`<p class="prior">Last matched revision: ${escape(team.lastFullyEvaluated.commit.slice(0,10))}, composite ${score(team.lastFullyEvaluated.composite)}</p>`:"";
  // One line states how the total is made; the components below show each part.
  const equation=team.composite!==null
    ?`Total <b>${score(team.composite)}${provisional?"*":""}</b> = Correctness <b>${escape(correctness)}</b> × Maintainability <b>${escape(maint)}</b> / 100`
    :notYet?"Not yet submitted"
    :`Total <b>—</b> · Correctness <b>${escape(correctness)}</b> · Maintainability <b>${escape(maint)}</b>`;
  const capped=team.maintainability.capped?`<span>Maintainability capped at ${score(team.maintainability.cap)}</span>`:"";
  return scoreRow(team, rank, `<article class="team"><header><div><h2>${escape(team.owner)}${approachMark(team.owner)}</h2><p>${escape(team.repository)} · ${revisionLink(team)}</p></div>`
    +`<p class="summary">${equation}</p></header>`
    +`${componentGrid(team)}${maintainabilityGrid(team)}${capped||prior?`<footer>${capped}${prior}</footer>`:""}</article>`);
}
// Each team's path to its current dot: its correctness and Delta Efficiency
// at each past judging round (history.json scores).  Maintainability uses the
// readability points recorded for that round (r) once there are any; rounds
// before the team's first recorded r use that first one, so the change of
// readability measure does not show up as movement (and the current points
// when none is recorded yet).  Rounds join continuously across kit changes.
function trails(shown,history){
  const out=new Map();
  if(!Array.isArray(history?.points))return out;
  for(const t of shown){
    const m=t.maintainability,read=m.diffReadabilityPoints,cap=m.cap??100;
    if(!Number.isFinite(read))continue;
    const rounds=history.points.filter(p=>p.scores?.[t.owner]);
    const firstR=rounds.find(p=>Number.isFinite(p.scores[t.owner].r))?.scores[t.owner].r??read;
    const pts=rounds.map(p=>{const sc=p.scores[t.owner];
      const own=Number.isFinite(sc.r),r=own?sc.r:firstR;
      return {ts:p.ts,kit:p.kit,c:sc.c,d:sc.d,r,ownR:own,m:Math.min(cap,sc.d+r)};});
    if(pts.length)out.set(t.owner,pts);
  }
  return out;
}
// The board as it stood at time `at` (an ISO timestamp, or null for now):
// each team at its last judged round up to then, its path cut there, and the
// axis bounds of the whole history so the frame stays still while scrubbing.
function scatterAt(teams,history,at){
  if(!at||!Array.isArray(history?.points))return scatter(teams,history);
  const live=teams.filter(t=>t.correctness.score!==null&&["current","provisional"].includes(t.maintainability.status)&&t.maintainability.score!==null);
  const full=trails(live,history),bounds=scatterBounds(live,full);
  const then=[];
  for(const t of live){
    const pts=(full.get(t.owner)??[]).filter(p=>p.ts<=at);
    if(!pts.length)continue;
    const last=pts[pts.length-1];
    then.push({owner:t.owner,composite:last.c*last.m/100,_when:`${last.ts.slice(0,16).replace("T"," ")} UTC`,_kit:last.kit,
      correctness:{score:last.c},
      maintainability:{status:"current",score:last.m,cap:t.maintainability.cap,codeDeltaPoints:last.d,diffReadabilityPoints:last.r}});
  }
  const cut={...history,points:history.points.filter(p=>p.ts<at)};
  return scatter(then,cut,bounds,at);
}
function scatterBounds(shown,paths){
  const floor25=vals=>{const lo=Math.min(...vals);return lo>25?Math.min(75,25*Math.floor(lo/25)):0;};
  const past=[...paths.values()].flat();
  return {X0:floor25([...shown.map(t=>t.correctness.score),...past.map(p=>p.c)]),
    Y0:floor25([...shown.map(t=>t.maintainability.score),...past.map(p=>p.m)])};
}
function scatter(teams,history=null,bounds=null,at=null){
  // Every ranked team.  A star on the label marks a provisional total: its
  // maintainability uses a cached readability measure (†), as in the table.
  // Drawn at the column's own width, so one unit is one pixel and the text
  // keeps the score table's size (F px) at any width.
  const F=16,W=Math.max(320,Math.round(graphs.clientWidth)||860),H=Math.round(Math.max(300,Math.min(520,W*0.56))),
    L=Math.round(F*3.9),R=16,T=F,B=Math.round(F*3.4),
    shown=teams.filter(t=>t.correctness.score!==null&&["current","provisional"].includes(t.maintainability.status)&&t.maintainability.score!==null);
  if(!shown.length)return "";
  // Zoom each axis to the populated area: once every team is above 25 on an
  // axis, it starts at the largest multiple of 25 below the lowest score
  // (never above 75), and its title states the range.
  const paths=trails(shown,history),past=[...paths.values()].flat();
  const {X0,Y0}=bounds??scatterBounds(shown,paths);
  const sx=v=>L+(W-L-R)*(v-X0)/(100-X0),sy=v=>H-B-(H-T-B)*(v-Y0)/(100-Y0);
  const ticks=lo=>[0,25,50,75,100].filter(v=>v>=lo);
  // Each label sits next to its dot: right, left, centered below, or centered
  // above.  The positions of all labels are chosen together: the assignment
  // where no label overlaps another label (or a dot), preferring right, then
  // left, below, above.  Only if none is clear does a label move a row away
  // from its dot.
  // One unit is one pixel.
  const dots=shown.map(t=>({t,x:sx(t.correctness.score),y:sy(t.maintainability.score),
    label:`${t.owner}${t.maintainability.status==="provisional"?"*":""}`}));
  // Label widths in the page's own font, measured (an estimate overstates them).
  const ctx=document.createElement("canvas").getContext("2d");
  ctx.font=`${F}px ${getComputedStyle(graphs).fontFamily}`;
  for(const d of dots)d.w=ctx.measureText(d.label).width;
  const POS=["right","left","below","above"],PREF={right:0,left:1,below:2,above:3};
  // A label centered below or above its dot slides sideways to stay inside
  // the plot when the dot is near its left or right edge.
  const mid=d=>Math.min(Math.max(d.x,L+2+d.w/2),W-4-d.w/2);
  const rect=(d,pos,dy=0)=>pos==="below"?{x0:mid(d)-d.w/2,x1:mid(d)+d.w/2,y0:d.y+6+dy,y1:d.y+6+F+dy}
    :pos==="above"?{x0:mid(d)-d.w/2,x1:mid(d)+d.w/2,y0:d.y-6-F+dy,y1:d.y-6+dy}
    :{x0:pos==="left"?d.x-7-d.w:d.x+7,x1:pos==="left"?d.x-7:d.x+7+d.w,y0:d.y-0.6*F+dy,y1:d.y+0.4*F+dy};
  const anchor=(d,pos,dy=0)=>pos==="below"?{x:mid(d),y:d.y+5+F+dy,a:"middle"}
    :pos==="above"?{x:mid(d),y:d.y-9+dy,a:"middle"}
    :{x:pos==="left"?d.x-7:d.x+7,y:d.y+F/3+dy,a:pos==="left"?"end":"start"};
  // Two labels whose ends merely touch (a few pixels) do not count as overlapping.
  const TOUCH=4;
  const hit=(a,b,slack=0)=>a.x0+slack<b.x1&&b.x0+slack<a.x1&&a.y0<b.y1&&b.y0<a.y1;
  const fits=r=>r.x0>=L+2&&r.x1<=W-4&&r.y0>=2&&r.y1<=H-B-2;
  const dotBox=d=>({x0:d.x-5,x1:d.x+5,y0:d.y-5,y1:d.y+5});
  // The cost of label i at position p, given the labels before it: its own
  // fit and preference, dots it covers, and labels 0..i-1 it overlaps.
  // Past-round markers of every team's path are lighter obstacles: 4 each, at
  // most 20 in all, so a long path never outweighs a label overlapping another
  // label (100) and pushes it a row away from its dot.
  const marks=past.map(p=>({x0:sx(p.c)-3,x1:sx(p.c)+3,y0:sy(p.m)-3,y1:sy(p.m)+3}));
  const own=(i,p)=>{const r=rect(dots[i],p);let c=PREF[p]+(fits(r)?0:1000);
    dots.forEach((e,k)=>{if(k!==i&&hit(r,dotBox(e)))c+=10;});
    return c+Math.min(20,4*marks.filter(m=>hit(r,m)).length);};
  const pair=(i,p,k,q)=>hit(rect(dots[i],p),rect(dots[k],q),TOUCH)?100:0;
  // Search only where labels can collide.  Two labels are linked if any of
  // their positions could overlap each other, or one could cover the other's
  // dot.  A label with no links takes its cheapest position (preferred, fits,
  // clear of dots and path markers); each
  // group of linked labels is searched on its own, exhaustively and pruned (a
  // partial layout already costing as much as the best found is abandoned).
  const n=dots.length;
  const linked=(i,k)=>POS.some(p=>{const r=rect(dots[i],p);return hit(r,dotBox(dots[k]))
    ||POS.some(q=>hit(r,rect(dots[k],q),TOUCH)||hit(rect(dots[k],q),dotBox(dots[i])));});
  const best=dots.map((d,i)=>POS.reduce((b,p)=>own(i,p)<own(i,b)?p:b,POS[0]));
  const seen=new Array(n).fill(false);
  for(let s0=0;s0<n;s0++){
    if(seen[s0])continue;
    const group=[s0];seen[s0]=true;
    for(let g=0;g<group.length;g++)for(let k=0;k<n;k++)if(!seen[k]&&linked(group[g],k)){seen[k]=true;group.push(k);}
    if(group.length===1)continue;
    let groupBest=null,groupCost=Infinity;const pos={};
    const search=(g,c)=>{if(c>=groupCost)return;if(g===group.length){groupCost=c;groupBest={...pos};return;}
      const i=group[g];
      for(const p of POS){let add=own(i,p);for(let h=0;h<g;h++)add+=pair(i,p,group[h],pos[group[h]]);pos[i]=p;search(g+1,c+add);}
      delete pos[i];};
    search(0,0);
    for(const i of group)best[i]=groupBest[i];
  }
  const offsets=dots.map(()=>0);
  dots.forEach((d,i)=>{const others=()=>dots.map((e,k)=>k===i?null:rect(e,best[k],offsets[k])).filter(Boolean);
    while(offsets[i]<6*F&&others().some(r=>hit(rect(d,best[i],offsets[i]),r,TOUCH)))offsets[i]+=F;});
  // A label moved away from its dot gets a thin leader line to the nearest
  // point of its box.
  const leader=(d,i)=>{if(!offsets[i])return "";const r=rect(d,best[i],offsets[i]);
    const px=Math.min(Math.max(d.x,r.x0),r.x1),py=Math.min(Math.max(d.y,r.y0),r.y1);
    return `<line class="leader" x1="${d.x.toFixed(1)}" y1="${d.y.toFixed(1)}" x2="${px.toFixed(1)}" y2="${py.toFixed(1)}"/>`;};
  const trailSvg=[...paths].map(([owner,ps])=>{
    const t=shown.find(x=>x.owner===owner),cur=[sx(t.correctness.score),sy(t.maintainability.score)];
    const xy=ps.map(p=>[sx(p.c),sy(p.m)]);
    const line=[...xy,cur].map(([x,y])=>`${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
    // A wide transparent copy of the line is the hover target.
    return `<g class="trail" data-owner="${escape(owner)}"><polyline class="hitline" points="${line}"/><polyline class="line" points="${line}"/>`
      +ps.map((p,k)=>`<circle cx="${xy[k][0].toFixed(1)}" cy="${xy[k][1].toFixed(1)}" r="2.5" data-tip="${escape(owner)}" data-when="${p.ts.slice(0,16).replace("T"," ")} UTC" data-c="${score(p.c)}" data-m="${score(p.m)}" data-d="${score(p.d)}" data-r="${score(p.r)}"${p.ownR?"":` data-rfirst="1"`} data-total="${score(p.c*p.m/100)}" data-kit="${escape(String(p.kit??"").replace("2.0.0-private","kit "))}"/>`).join("")+`</g>`;
  }).join("");
  const pts=dots.map((d,i)=>{const t=d.t,cached=t.maintainability.status==="provisional",a=anchor(d,best[i],offsets[i]);
    return `<g class="team" data-owner="${escape(t.owner)}">${leader(d,i)}<circle cx="${d.x.toFixed(1)}" cy="${d.y.toFixed(1)}" r="4" data-tip="${escape(t.owner)}" data-when="${t._when??"current"}"${t._kit?` data-kit="${escape(String(t._kit).replace("2.0.0-private","kit "))}"`:""} data-c="${score(t.correctness.score)}" data-m="${score(t.maintainability.score)}" data-d="${score(t.maintainability.codeDeltaPoints)}" data-r="${score(t.maintainability.diffReadabilityPoints)}" data-total="${score(t.composite)}"${cached?` data-note="provisional: readability cached from an earlier revision"`:""}/><text x="${a.x.toFixed(1)}" y="${a.y.toFixed(1)}"${a.a!=="start"?` text-anchor="${a.a}"`:""}>${escape(d.label)}</text></g>`;}).join("");
  const note=shown.some(t=>t.maintainability.status==="provisional")
    ?`<p class="muted">* A provisional total: its readability is a cached measure (†), taken on an earlier revision, until the weekly measurement reaches the team's current code.</p>`:"";
  return `<section><h2>Correctness and maintainability</h2><svg class="scatter" viewBox="0 0 ${W} ${H}" role="img" aria-label="Correctness versus Maintainability"><path d="M${L} ${T}V${H-B}H${W-R}"/><text x="${(L+W-R)/2}" y="${H-6}" text-anchor="middle">Correctness (${X0}-100)</text><text x="${F}" y="${(T+H-B)/2}" transform="rotate(-90 ${F} ${(T+H-B)/2})" text-anchor="middle">Maintainability (${Y0}-100)</text>`
    +ticks(X0).map(v=>`<g class="tick"><text x="${sx(v)}" y="${H-B+F+4}" text-anchor="middle">${v}</text></g>`).join("")
    +ticks(Y0).map(v=>`<g class="tick"><text x="${L-8}" y="${sy(v)+F/3}" text-anchor="end">${v}</text></g>`).join("")+trailSvg+pts+`</svg>${note}</section>`;
}
    function spark(owner, history) {
        const vals = history.map(p => p.teams && p.teams[owner]).filter(v => typeof v === 'number');
        if (vals.length < 2) return '';
        const W = 100, H = 20, padR = 4, padV = 2.5;
        const lo = Math.min(...vals), hi = Math.max(...vals, lo + 5);
        const y = v => H - padV - ((v - lo) / (hi - lo)) * (H - 2 * padV);
        const pts = vals.map((v, i) => `${((i / (vals.length - 1)) * (W - padR)).toFixed(2)},${y(v).toFixed(2)}`).join(' ');
        return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Total score by judging round: ${vals.map(score).join(', ')}"><polyline fill="none" stroke="var(--heading)" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" points="${pts}"/>`
            + `<circle cx="${W - padR}" cy="${y(vals[vals.length - 1]).toFixed(2)}" r="2.5" fill="var(--heading)"/></svg>`;
    }
function awaiting(){
  document.getElementById("meta").textContent="Phase II scoring has not run yet. The judge starts shortly after the kit release and then checks new revisions every eight hours.";
  document.getElementById("standings").innerHTML=scoreTable(FINALISTS.map(f=>scoreRow(f,null,`<h2>${escape(f.owner)}</h2><p>${escape(f.repository)} · Awaiting first score</p>`)).join(""));
}
fetch("/leaderboard/phase2/data.json",{cache:"no-store"}).then(r=>r.ok?r.json():null).catch(()=>null).then(board=>{
  if(!board||!Array.isArray(board.teams)){awaiting();return;}
  // A team that has not entered (nothing submitted: no correctness run, no code delta) is left off the board; it
  // appears once it submits.
  board.teams=board.teams.filter(t=>!(t.correctness?.status==="ineligible"&&t.codeDelta?.status==="pending"));
  let rank=0;
  const rows=board.teams.map((t,i)=>{if(t.rankEligible&&t.composite!==board.teams[i-1]?.composite)rank=i+1;return row(t,rank,board.maximumScore);}).join("");
  document.getElementById("meta").replaceChildren(lastRunTime(board.generatedAt), ` · Kit ${board.kit?.version??"—"}`);
  document.getElementById("standings").innerHTML=rows?scoreTable(rows):"<p>No submissions have been scored.</p>";
  markPlayStatus(document.getElementById("standings"));
  if (!graphs) return;
  let history=null,at=null,timeline=null,notes=null;
  // The slider sits right under the plot; the plot's own footnotes follow it.
  const draw=()=>{graphs.innerHTML=scatterAt(board.teams,history,at);
    if(timeline&&!timeline.hidden)notes.replaceChildren(...graphs.querySelectorAll("section > p"));};
  draw();
  // A time slider under the plot backs the board up to any judged round: each
  // team at its last round by then, its path cut there.  The far right is now.
  timeline=document.createElement("div");timeline.className="scatter-time";timeline.hidden=true;
  notes=document.createElement("div");
  graphs.after(timeline,notes);
  const fmt=ts=>new Date(ts).toLocaleString(undefined,{month:"short",day:"numeric",hour:"numeric",minute:"2-digit"});
  const setupTimeline=()=>{
    const stamps=[...new Set(history.points.filter(p=>p.scores&&Object.keys(p.scores).length).map(p=>p.ts))].sort();
    if(!stamps.length)return;
    timeline.innerHTML=`<label for="scatter-at">As of</label><input id="scatter-at" type="range" min="0" max="${stamps.length}" step="1" value="${stamps.length}"><output for="scatter-at">now</output><p class="trail-note">Faint lines trace each team's path through past judging rounds (point at a team to see it); the slider backs the board up to any round. Rounds before the current readability measure use each team's first measurement under it.</p>`;
    const input=timeline.querySelector("input"),out=timeline.querySelector("output");
    input.setAttribute("aria-label","Show the board as of a past judging round");
    input.addEventListener("input",()=>{const i=Number(input.value);
      at=i>=stamps.length?null:stamps[i];out.textContent=at?fmt(at):"now";tip.hidden=true;draw();});
    timeline.hidden=false;draw();
  };
  // Pointing at a team (its dot, label or path) highlights its path and fades
  // the others; tapping does the same, and tapping elsewhere clears it.
  const highlight=owner=>{const svg=graphs.querySelector("svg.scatter");if(!svg)return;
    svg.classList.toggle("hl",!!owner);
    for(const g of svg.querySelectorAll("[data-owner]"))g.classList.toggle("on",g.dataset.owner===owner);};
  const ownerAt=e=>e.target.closest?.("svg.scatter [data-owner]")?.dataset.owner??null;
  // Our own tooltip for dots and path markers: it appears at once, unlike the
  // browser's native title.
  const tip=document.createElement("div");tip.className="scatter-tip";tip.hidden=true;document.body.append(tip);
  const showTip=(el,e)=>{const d=el.dataset;
    const row=(k,v,sub="")=>`<tr><td>${k}</td><td class="n">${escape(v)}</td><td class="sub">${sub}</td></tr>`;
    tip.innerHTML=`<div><b>${escape(d.tip)}</b> <span class="when">${escape(d.when)}${d.kit?` &middot; ${escape(d.kit)}`:""}</span></div><table>`
      +row("Correctness",d.c)
      +row("Maintainability",d.m,`= ${escape(d.d)} delta + ${escape(d.r)} readability${d.rfirst?" (as first measured on today's bank)":""}`)
      +row("Total",d.total,"correctness &times; maintainability / 100")+`</table>`
      +(d.note?`<div class="when">${escape(d.note)}</div>`:"");
    tip.hidden=false;placeTip(e);};
  const placeTip=e=>{let x=e.clientX+14,y=e.clientY+14;
    if(x+tip.offsetWidth>window.innerWidth-8)x=e.clientX-14-tip.offsetWidth;
    if(y+tip.offsetHeight>window.innerHeight-8)y=e.clientY-14-tip.offsetHeight;
    tip.style.left=`${Math.max(4,x)}px`;tip.style.top=`${Math.max(4,y)}px`;};
  window.addEventListener("scroll",()=>{tip.hidden=true;},{passive:true});
  const tipAt=e=>e.target.closest?.("svg.scatter [data-tip]");
  graphs.addEventListener("mouseover",e=>{highlight(ownerAt(e));const el=tipAt(e);if(el)showTip(el,e);else tip.hidden=true;});
  graphs.addEventListener("mousemove",e=>{if(!tip.hidden)placeTip(e);});
  graphs.addEventListener("mouseleave",()=>{highlight(null);tip.hidden=true;});
  graphs.addEventListener("click",e=>{highlight(ownerAt(e));const el=tipAt(e);if(el)showTip(el,e);else tip.hidden=true;});
  // Redraw at the new column width, so the text stays at the table's size.
  let resizeTimer=null,lastWidth=graphs.clientWidth;
  window.addEventListener("resize",()=>{clearTimeout(resizeTimer);resizeTimer=setTimeout(()=>{
    if(graphs.clientWidth!==lastWidth){lastWidth=graphs.clientWidth;draw();}},150);});
  fetch("/leaderboard/phase2/history.json",{cache:"no-store"}).then(r=>r.ok?r.json():null).then(h=>{
    if(Array.isArray(h?.points)){
      for(const cell of document.querySelectorAll(".spark[data-owner]")) cell.innerHTML=spark(cell.dataset.owner,h.points);
      // Redraw the scatter with each team's path through past rounds.
      history=h;draw();setupTimeline();
    }
  }).catch(()=>{});
});
