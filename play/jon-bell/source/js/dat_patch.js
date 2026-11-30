// js/dat_patch.js
// The dat/ changes of the Phase II C checkpoint (NetHack 5.0.1 work in
// progress), kept as edits to the 5.0.0 texts that dat_bundle.js holds.
//
// Each edit is [find, replacement] for String.prototype.replace: `find`
// matches exactly one place in the 5.0.0 file, and "$&" in a replacement is
// the found text itself, so "$&\n..." adds lines after it and "...\n$&" adds
// lines before it.  /$/ appends to the file.  Lua comments and blank lines of
// the C files are left out.

const DAT_EDITS = {
    // two encyclopedia typos
    'data.base': [
        ['13:37-42', '13:37-40'],
        ['_atiku_', '_akitu_'],
    ],
    history: [
        ['begain', 'began'],
    ],
    // no monsters are generated in the vault and the treasuries of Fort Ludios
    'knox.lua': [
        ['des.region(selection.area(46,13,48,13),"lit")', `$&
des.exclusion({ type = "monster-generation", region = {21,08,35,11} })
des.exclusion({ type = "monster-generation", region = {19,06,21,06} })
des.exclusion({ type = "monster-generation", region = {19,13,21,13} })
des.exclusion({ type = "monster-generation", region = {46,06,48,06} })
des.exclusion({ type = "monster-generation", region = {46,13,48,13} })`],
    ],
    'medusa-1.lua': [
        ['"jellyfish",02,02', '"jellyfish",03,02'],
    ],
    // the Monk locate level is now a mines-style cave around one of two
    // lava (or water) formations; everything above its objects is new
    'Mon-loca.lua': [
        [/des\.level_init.*-- Objects/s, `des.level_init({ style = "mines", fg = ".", smoothed = true, joined = true, lit = 1, walled = true });
des.level_flags("mazelevel", "noflip");
local floor = selection.match("."):grow();
des.terrain({ selection = floor, typ = ".", lit = 1 });
des.terrain({ selection = selection.rect(00,00,78,20), typ = " " });
des.region(selection.area(00,00,78,20), "lit")
des.non_diggable(selection.area(00,00,75,20))
local formations = {
[[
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
]],
[[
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
]],
};
des.map({ halign = "center", valign = "center",
          map = formations[math.random(#formations)], lit = 1,
          contents = function() end });
if (percent(75)) then
   des.replace_terrain({ selection = selection.negate(), fromterrain ="L", toterrain = "P" });
end
des.wallify();
des.stair("up")
des.stair("down")
-- Objects`],
    ],
    // callbacks run in name order, not in pairs() order
    'nhcore.lua': [
        ['   for k, v in pairs(nh_lua_variables[cbname]) do', `   local names = {};
$&
      names[#names + 1] = k;
   end
   table.sort(names);
   for _, k in ipairs(names) do`],
    ],
    // table_stringify() visits keys in sorted order
    'nhlib.lua': [
        ['   for key, value in pairs(tbl) do', `   local keys = {};
   for key in pairs(tbl) do
      keys[#keys + 1] = key;
   end
   table.sort(keys, function(a, b) return tostring(a) < tostring(b) end);
   for _, key in ipairs(keys) do
      local value = tbl[key];`],
    ],
    // a 16th themed-room fill, and the unlocked chest is asked for by its new name
    'themerms.lua': [
        ['};\n\nthemerooms = {', `   {
      name = "Meat",
      contents = function(rm)
         local meats = { "meatball", "meatball", "meat ring",
                         "meat stick", "enormous meatball" };
         local i = d(5, 5);
         while (i > 0) do
            local meatidx = math.random(#meats);
            des.object({ id = meats[meatidx] });
            i = i - meatidx;
         end
         if (nh.level_difficulty() > 8 and percent(75)) then
            des.monster({ id = "flesh golem", waiting = true });
         end
      end,
   },
$&`],
        ['olocked = "no"', 'locked = false'],
    ],
    // Tourist quest: Ankh-Morpork citizens on the first filler level
    'Tou-fila.lua': [
        [/$/, `des.monster({ id = "dwarf", peaceful = 1})
if percent(50) then
	des.monster({ id = "dwarf", peaceful = 1})
	des.monster({ id = "dwarf", peaceful = 1})
end;
if percent(50) then
	des.monster({ id = "rock troll", peaceful = 1})
	des.monster({ id = "rock troll", peaceful = 1})
end;
`],
    ],
    // Tourist quest: ten Discworld characters, each on 10% of locate levels
    'Tou-loca.lua': [
        [/$/, `if percent(10) then
	des.monster({id="wizard", name="Rincewind", female=0, peaceful=1, keep_default_invent=false})
end
if percent(10) then
	des.monster({id="barbarian", name="Cohen", female=0, peaceful=1, keep_default_invent=false})
end
if percent(10) then
	des.monster({id="barbarian", name="Hrun", female=0, peaceful=1, keep_default_invent=false})
end
if percent(10) then
	des.monster({id="wizard", name="Ridcully", female=0, peaceful=1, keep_default_invent=false})
end
if percent(10) then
	des.monster({id="wizard", name="the Bursar", female=0, peaceful=1, keep_default_invent=false})
end
if percent(10) then
	des.monster({id="cleric", name="Mightily Oats", female=0, peaceful=1, keep_default_invent=false})
end
if percent(10) then
	des.monster({id="watch captain", name="Vimes", female=0, peaceful=1})
end
if percent(10) then
	des.monster({id="dwarf", name="Cheery", female=1, peaceful=1, keep_default_invent=false})
end
if percent(10) then
	des.monster({id="clay golem", name="Dorfl", female=0, peaceful=1, keep_default_invent=false})
end
if percent(10) then
	des.monster({id="clay golem", name="Gladys", female=1, peaceful=1, keep_default_invent=false})
end
`],
    ],
    // Tourist quest home: a wider Brass Bridge lined with wumpus statues,
    // named watchmen on it and four more Discworld characters
    'Tou-strt.lua': [
        ['.    ..    .', '.   ....   .'],
        ['}   ..   }', '}  ....  }'],
        ['"watchman", 35, 08', '{id="watchman", x=35, y=08, name="Sergeant Colon", female=0}'],
        ['"watchman", 36, 08', '{id="watchman", x=36, y=08, name="Corporal Nobbs", female=0}'],
        ['des.monster("kraken", 37, 09)', `$&
des.monster({id="barbarian", peaceful=1, name="Bravd", female=0, keep_default_invent=false})
des.monster({id="rogue", peaceful=1, name="the Weasel", female=0, keep_default_invent=false})
des.monster({id="werewolf", peaceful=1, name="Angua", female=1})
des.monster({id="rock troll", peaceful=1, name="Detritus", female=0})
des.object({id="statue", montype="wumpus", x=34,y=8, historic=1, contents=0})
des.object({id="statue", montype="wumpus", x=37,y=8, historic=1, contents=0})
des.object({id="statue", montype="wumpus", x=34,y=10, historic=1, contents=0})
des.object({id="statue", montype="wumpus", x=37,y=10, historic=1, contents=0})`],
    ],
    // tutorial: one more engraved hint
    'tut-1.lua': [
        ['carrying too much.", degrade = false });', `$&
des.engraving({ coord = { 70,13 }, type = "burn", text = "Drop multiple items with '" .. tut_key("droptype") .. "'", degrade = false });`],
    ],
};

/** The text of dat/<fname> at the Phase II checkpoint, given its 5.0.0 text. */
export function dat_patched(fname, text) {
    for (const [find, replacement] of DAT_EDITS[fname] ?? [])
        text = text.replace(find, replacement);
    return text;
}
