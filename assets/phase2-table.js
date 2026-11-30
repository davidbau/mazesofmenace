import { playLink } from "/assets/play-link.js";
import { lastRunTime } from "/assets/last-run.js";
// Renders ./phase2/data.json, the aggregate leaderboard the Phase II judge
// mirrors there, with the same markup as phase2/site/render.mjs.
const FINALISTS=[{"owner":"asriniva","repository":"asriniva/teleport-contest"},{"owner":"daoa0601","repository":"daoa0601/teleport-contest"},{"owner":"JadenZhou","repository":"JadenZhou/teleport-contest"},{"owner":"jon-bell","repository":"jon-bell/teleport-contest-soln"},{"owner":"jrqc","repository":"jrqc/teleport-contest"},{"owner":"lockwo","repository":"lockwo/teleport-contest"},{"owner":"NoahBPeterson","repository":"NoahBPeterson/teleport-contest"},{"owner":"richie3366","repository":"richie3366/teleport-contest"},{"owner":"rohitgandikota","repository":"rohitgandikota/teleport-contest"},{"owner":"serteal","repository":"serteal/teleport-contest"},{"owner":"Teoman21","repository":"Teoman21/teleport-contest"},{"owner":"vtjeng","repository":"vtjeng/teleport-contest"}];
const escape=value=>String(value).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"})[c]);
const score=value=>value===null||value===undefined?"—":Number(value).toFixed(1);
const date=value=>value?new Date(value).toISOString().slice(0,10):"—";

const graphs = document.getElementById("scatter");

function scoreTable(rows) {
    const labels = ['Rank', 'Team', 'Total', 'Correctness', 'Base', 'Extension', 'Livesnap', 'Undo', 'Maintainability', 'Delta', 'Readability'];
    if (graphs) labels.push('Progress');
    return '<div class="table-wrap"><table class="scores" aria-label="Phase II leaderboard"><thead><tr>'
        + labels.map(label => `<th scope="col">${label}</th>`).join('')
        + '</tr></thead><tbody>' + rows + '</tbody></table></div>';
}

function scoreRow(team, rank, detail) {
    const panel = 'detail-' + escape(team.owner);
    const provisional = team.maintainability?.status === 'provisional';
    const correctness = team.correctness;
    const unsubmitted = correctness?.status === 'ineligible' && team.codeDelta?.status === 'pending';
    const cell = (value, marker = '') => `<td>${score(value ?? null)}${marker}</td>`;
    const component = id => correctness?.components.find(c => c.id === id)?.pointsEarned;
    const reading = provisional ? team.maintainability.diffReadabilityPoints
        : team.readability?.status === 'current' ? team.readability.score / 2 : null;
    const body = !correctness || unsubmitted
        ? `<td class="status" colspan="9">${unsubmitted ? 'Not yet submitted' : 'Awaiting first score'}</td>`
        : `<td class="total">${score(team.composite)}${provisional ? '<sup title="Provisional total">*</sup>' : ''}</td>`
          + (correctness.score === null ? `<td>${escape(correctness.status === 'ineligible' ? 'N/A' : correctness.status)}</td>` : cell(correctness.score))
          + ['base','extension','livesnap','undo'].map(id => cell(component(id))).join('')
          + cell(team.maintainability.score) + cell(team.codeDelta?.rawPoints) + cell(reading, provisional && reading != null ? '<sup title="Provisional readability">†</sup>' : '');
    return `<tr><td><span class="rank">${team.rankEligible ? rank : '—'}</span></td>`
        + `<th scope="row"><span class="team-actions"><button class="team-name" popovertarget="${panel}" aria-label="Score details for ${escape(team.owner)}">${escape(team.owner)}</button> ${playLink(team.owner)}</span>`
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
    return `<div class="component"><span>${escape(c.label)}</span>${v===null?"<span class=\"missing\">pending</span>":meter(v,c.label)}<small>${c.passing}/${c.cases} complete cases · ${score(c.pointsEarned)}/${c.points} points</small></div>`;}).join("")}</div>`;
}
function row(team,rank,max){
  const provisional=team.maintainability.status==="provisional",assumed=provisional&&team.readability.latest===null,
    reading=team.readability.status==="current"?score(team.readability.score):team.readability.status,
    maint=["current","provisional"].includes(team.maintainability.status)?`${score(team.maintainability.score)}${team.maintainability.capped?" (capped)":""}${provisional?" (provisional)":""}`:team.maintainability.status,
    notYet=team.correctness.status==="ineligible"&&team.codeDelta?.status==="pending",
    correctness=team.correctness.score===null?(notYet?"not yet submitted":team.correctness.status==="ineligible"?"N/A":team.correctness.status):score(team.correctness.score),
    prior=team.lastFullyEvaluated&&team.composite===null?`<p class="prior">Last matched revision: ${escape(team.lastFullyEvaluated.commit.slice(0,10))}, composite ${score(team.lastFullyEvaluated.composite)}</p>`:"",
    diff=team.codeDelta?.diffStat?` <small title="Files and lines changed in the judged source since Phase One; informational, not scored">${team.codeDelta.diffStat.filesChanged} files, +${team.codeDelta.diffStat.linesAdded}/−${team.codeDelta.diffStat.linesDeleted}</small>`:"";
  const readNote=assumed?"<span>Diff readability not yet measured; assumed 50% until the first weekly measurement"
    :provisional?`<span>Diff readability carried from <code>${escape(team.readability.latest.commit.slice(0,10))}</code>, measured ${date(team.readability.latest.measuredAt)}; it is remeasured weekly`
    :team.readability.measuredAt?`<span>Diff readability measured ${date(team.readability.measuredAt)}`
    :"<span>Diff readability not yet measured";
  return scoreRow(team, rank, `<article class="team"><header><div><h2>${escape(team.owner)}</h2><p>${escape(team.repository)} · <code>${escape(team.commit.slice(0,10))}</code></p></div>`
    +`<div class="summary"><span>Correctness <b>${escape(correctness)}</b></span><span>Delta Efficiency <b>${score(team.codeDelta?.rawPoints??null)}/50</b>${diff}</span>`
    +`<span>Diff Readability <b>${team.readability.status==="current"?`${score(0.5*team.readability.score)}/50`:provisional?`${score(team.maintainability.diffReadabilityPoints)}/50 (${assumed?"assumed":"provisional"})`:escape(reading)}</b></span>`
    +`<span>Maintainability <b>${escape(maint)}</b></span><span>Total <b>${score(team.composite)}</b></span></div></header>`
    +`${componentGrid(team)}<footer>${meter(team.composite,"Composite","composite",max||1)}${readNote}${team.maintainability.capped?` · Maintainability capped at ${score(team.maintainability.cap)}`:""}</span>${prior}</footer></article>`);
}
function scatter(teams){
  const current=teams.filter(t=>t.correctness.score!==null&&t.maintainability.status==="current"&&t.maintainability.score!==null);
  if(!current.length)return "";
  const pts=current.map(t=>{const x=44+4.8*t.correctness.score,y=516-4.6*t.maintainability.score;
    return `<g><circle cx="${x}" cy="${y}" r="7"><title>${escape(t.owner)}: correctness ${score(t.correctness.score)}, maintainability ${score(t.maintainability.score)}</title></circle><text x="${x+10}" y="${y+4}">${escape(t.owner)}</text></g>`;}).join("");
  return `<section><h2>Correctness and maintainability</h2><svg class="scatter" viewBox="0 0 560 550" role="img" aria-label="Correctness versus Maintainability"><path d="M44 56V516H524"/><text x="220" y="545">Correctness (0-100)</text><text x="15" y="340" transform="rotate(-90 15 340)">Maintainability (0-100)</text>`
    +[0,25,50,75,100].map(v=>`<g class="tick"><text x="${38+4.8*v}" y="533">${v}</text><text x="22" y="${521-4.6*v}">${v}</text></g>`).join("")+pts+"</svg></section>";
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
  let rank=0;
  const rows=board.teams.map((t,i)=>{if(t.rankEligible&&t.composite!==board.teams[i-1]?.composite)rank=i+1;return row(t,rank,board.maximumScore);}).join("");
  document.getElementById("meta").replaceChildren(lastRunTime(board.generatedAt), ` · Kit ${board.kit?.version??"—"}`);
  document.getElementById("standings").innerHTML=rows?scoreTable(rows):"<p>No submissions have been scored.</p>";
  if (!graphs) return;
  graphs.innerHTML=scatter(board.teams);
  fetch("/leaderboard/phase2/history.json",{cache:"no-store"}).then(r=>r.ok?r.json():null).then(history=>{
    if(Array.isArray(history?.points)){
      for(const cell of document.querySelectorAll(".spark[data-owner]")) cell.innerHTML=spark(cell.dataset.owner,history.points);
    }
  }).catch(()=>{});
});
