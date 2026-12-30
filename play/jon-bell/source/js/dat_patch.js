// js/dat_patch.js
// The dat/ changes of the Phase II C checkpoint (NetHack 5.0.1 work in
// progress), kept as edits to the 5.0.0 texts that dat_bundle.js holds.
//
// Each edit is [find, replacement] for String.prototype.replace: `find`
// matches exactly one place in the 5.0.0 file, and "$&" in a replacement is
// the found text itself, so "$&\n..." adds lines after it and "...\n$&" adds
// lines before it.  /$/ appends to the file.  Lua comments and blank lines of
// the C files are left out.

const LUA_EVENT_CALLBACKS_IN_NAME_ORDER = ['   for k, v in pairs(nh_lua_variables[cbname]) do',
    'local names={}; $& names[#names+1]=k; end; table.sort(names); for _,k in ipairs(names) do'];

const UNLOCK_WATER_VAULT_CHEST_FOR_GLASS = ['olocked = "no"', 'locked = false'];

const MONK_LOCATE_FORMATIONS = {
    'wu wei': `[[
......................xxxx
..L............L...L....xx
..LLLLLLLLL.....L..L.....x
.L.L.L.L.L....LLLLLLLLL..x
...L.L.L.L........L...L...
.LLLLLLLLLLL.....LLLLLLL..
...L.L.L.L.......L.....L..
...L.L.L.L......LLLLLLLLL.
..LLLLLLLLL....L........L.
..............L.L.L.L.L.L.
..L.L..L..L.....L.L.L...L.
.L...L..L..L...L..L....LL.
..........................
]]`,
    alternate: `[[
..........................
.LLLLL.L...........LLLLL..
...L...LLLLL.......L......
...L...L..L....LLLLLLLLLL.
..L..L.L..L....L...L....L.
.LLLL.L.L.L....L.LLLLLL...
...L....L.L....L...L...L..
...L.....L.....L...LLLL...
.LLLLL...L.....L.L.L.L.L..
...L....L.L....L.LLL.LLL..
...LLL..L.L...L....L.L....
.LLL...L...L..L.LLLLLLLLL.
..........................
]]`,
};

const MONK_LOCATE_LAVA_CAVERN = `des.level_init({style="mines",fg=".",smoothed=true,joined=true,lit=1,walled=true});
des.level_flags("mazelevel","noflip");
local floor=selection.match("."):grow();
des.terrain({selection=floor,typ=".",lit=1});
des.terrain({selection=selection.rect(0,0,78,20),typ=" "});
des.region(selection.area(0,0,78,20),"lit")
des.non_diggable(selection.area(0,0,75,20))
local formations={${MONK_LOCATE_FORMATIONS['wu wei']},${MONK_LOCATE_FORMATIONS.alternate}};
des.map({halign="center",valign="center",map=formations[math.random(#formations)],lit=1,contents=function() end});
if percent(75) then des.replace_terrain({selection=selection.negate(),fromterrain="L",toterrain="P"}); end
des.wallify();des.stair("up");des.stair("down")
-- Objects`;

const TOURIST_LOCATE_VISITORS = [
    ['wizard', 'Rincewind', 0], ['barbarian', 'Cohen', 0], ['barbarian', 'Hrun', 0],
    ['wizard', 'Ridcully', 0], ['wizard', 'the Bursar', 0], ['cleric', 'Mightily Oats', 0],
    ['watch captain', 'Vimes', 0, {keep_default_invent: true}], ['dwarf', 'Cheery', 1],
    ['clay golem', 'Dorfl', 0], ['clay golem', 'Gladys', 1],
];

const TOURIST_HOME_VISITORS = [
    ['barbarian', 'Bravd', 0], ['rogue', 'the Weasel', 0],
    ['werewolf', 'Angua', 1, {keep_default_invent: true}],
    ['rock troll', 'Detritus', 0, {keep_default_invent: true}],
];

function peacefulTouristMonsters(rows, chancePercent) {
    return rows.map(([id, name, female, {keep_default_invent = false} = {}]) => {
        const inventory = keep_default_invent ? '' : ',keep_default_invent=false';
        const monster = `des.monster({id="${id}",name="${name}",female=${female},peaceful=1${inventory}})`;
        return chancePercent ? `if percent(${chancePercent}) then ${monster} end` : monster;
    }).join('\n');
}

const FORT_LUDIOS_TREASURY_EXCLUSIONS = [
    [21, 8, 35, 11],
    [19, 6, 21, 6], [19, 13, 21, 13],
    [46, 6, 48, 6], [46, 13, 48, 13],
];

const TOURIST_UPPER_FILLER_CITIZENS =
    'des.monster({id="dwarf",peaceful=1})\n'
    + ['dwarf', 'rock troll'].map(id =>
        `if percent(50) then des.monster({id="${id}",peaceful=1}) des.monster({id="${id}",peaceful=1}) end;`).join('\n') + '\n';

const TOURIST_HOME_RIVER_APPROACHES = [
    ['.    ..    .', '.   ....   .'],
    ['}   ..   }', '}  ....  }'],
];

const DAT_EDITS = {
    // Tourist quest: Ankh-Morpork citizens on the first filler level
    'Tou-fila.lua': [[/$/, TOURIST_UPPER_FILLER_CITIZENS]],
    // Tourist quest: ten Discworld characters, each on 10% of locate levels
    'Tou-loca.lua': [[/$/, peacefulTouristMonsters(TOURIST_LOCATE_VISITORS, 10) + '\n']],
    // Tourist quest home: a wider Brass Bridge lined with wumpus statues,
    // named watchmen on it and four more Discworld characters
    'Tou-strt.lua': [
        ...TOURIST_HOME_RIVER_APPROACHES,
        ['"watchman", 35, 08', '{id="watchman",x=35,y=8,name="Sergeant Colon",female=0}'],
        ['"watchman", 36, 08', '{id="watchman",x=36,y=8,name="Corporal Nobbs",female=0}'],
        ['des.monster("kraken", 37, 09)', '$&\n' + peacefulTouristMonsters(TOURIST_HOME_VISITORS)
            + '\n' + [8, 10].flatMap(y => [34, 37].map(x =>
            `des.object({id="statue",montype="wumpus",x=${x},y=${y},historic=1,contents=0})`)).join('\n')],
    ],
    // two encyclopedia typos
    'data.base': [['13:37-42', '13:37-40'], ['_atiku_', '_akitu_']],
    history: [['begain', 'began']],
    // no monsters are generated in the vault and the treasuries of Fort Ludios
    'knox.lua': [[
        'des.region(selection.area(46,13,48,13),"lit")',
        '$&\n' + FORT_LUDIOS_TREASURY_EXCLUSIONS
            .map(bounds => `des.exclusion({type="monster-generation",region={${bounds}}})`).join('\n'),
    ]],
    'medusa-1.lua': [['"jellyfish",02,02', '"jellyfish",03,02']],
    // the Monk locate level is now a mines-style cave around one of two
    // lava (or water) formations; everything above its objects is new
    'Mon-loca.lua': [[/des\.level_init.*-- Objects/s, MONK_LOCATE_LAVA_CAVERN]],
    // Run each event's callbacks in name order.
    'nhcore.lua': [LUA_EVENT_CALLBACKS_IN_NAME_ORDER],
    // table_stringify() visits keys in sorted order
    'nhlib.lua': [['   for key, value in pairs(tbl) do',
        'local keys={}; for key in pairs(tbl) do keys[#keys+1]=key; end; table.sort(keys,function(a,b) return tostring(a)<tostring(b) end); for _,key in ipairs(keys) do local value=tbl[key];']],
    // a 16th themed-room fill, and the unlocked chest is asked for by its new name
    'themerms.lua': [
        ['};\n\nthemerooms = {',
`{name="Meat",contents=function(rm)
local meats={"meatball","meatball","meat ring","meat stick","enormous meatball"};
local i=d(5,5);
while i>0 do local m=math.random(#meats); des.object({id=meats[m]}); i=i-m; end
if nh.level_difficulty()>8 and percent(75) then des.monster({id="flesh golem",waiting=true}); end
end},
$&`],
        UNLOCK_WATER_VAULT_CHEST_FOR_GLASS,
    ],
    // tutorial: one more engraved hint
    'tut-1.lua': [['carrying too much.", degrade = false });',
        `$&\ndes.engraving({coord={70,13},type="burn",text="Drop multiple items with '"..tut_key("droptype").."'",degrade=false});`]],
};

/** The text of dat/<fname> at the Phase II checkpoint, given its 5.0.0 text. */
export function dat_patched(fname, text) {
    for (const [find, replacement] of DAT_EDITS[fname] ?? [])
        text = text.replace(find, replacement);
    return text;
}
