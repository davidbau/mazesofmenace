// Generated from src/ported/cmd.js by scripts/generate-native-address.mjs.
import { bindAddress } from '../c-runtime/context.js';
import { createNativeAddressNamespace } from '../nethack/native/address/cmd.js';

export const extcmdlist = C => [
    [
        C.u8(35),
        C.literal("#"),
        C.literal("enter and perform an extended command"),
        C.functionPointer("doextcmd"),
        C.u32(C.i32((C.i32((1 | 8)) | 128))),
        0
    ],
    [
        C.u8((C.i32(((63) - 128)))),
        C.literal("?"),
        C.literal("list all extended commands"),
        C.functionPointer("doextlist"),
        C.u32(C.i32((C.i32((C.i32((1 | 2)) | 8)) | 128))),
        0
    ],
    [
        C.u8((C.i32(((97) - 128)))),
        C.literal("adjust"),
        C.literal("adjust inventory letters"),
        C.functionPointer("doorganize"),
        C.u32(C.i32((C.i32((1 | 2)) | 8))),
        0
    ],
    [
        C.u8((C.i32(((65) - 128)))),
        C.literal("annotate"),
        C.literal("name current level"),
        C.functionPointer("donamelevel"),
        C.u32(C.i32((C.i32((C.i32((1 | 2)) | 8)) | 128))),
        0
    ],
    [
        C.u8(97),
        C.literal("apply"),
        C.literal("apply (use) a tool (pick-axe, key, lamp...)"),
        C.functionPointer("doapply"),
        C.u32(128),
        0
    ],
    [
        C.u8((C.i32((31 & (120))))),
        C.literal("attributes"),
        C.literal("show your attributes"),
        C.functionPointer("doattributes"),
        C.u32(C.i32((1 | 8))),
        0
    ],
    [
        C.u8(64),
        C.literal("autopickup"),
        C.literal("toggle the 'autopickup' option on/off"),
        C.functionPointer("dotogglepickup"),
        C.u32(C.i32((1 | 8))),
        0
    ],
    [
        C.u8(0),
        C.literal("bugreport"),
        C.literal("file a bug report"),
        C.functionPointer("dobugreport"),
        C.u32(C.i32((8 | 32))),
        0
    ],
    [
        C.u8(67),
        C.literal("call"),
        C.literal("name a monster, specific object, or type of object"),
        C.functionPointer("docallcmd"),
        C.u32(C.i32((1 | 8))),
        0
    ],
    [C.u8(90), C.literal("cast"), C.literal("zap (cast) a spell"), C.functionPointer("docast"), C.u32(1), 0],
    [
        C.u8((C.i32(((99) - 128)))),
        C.literal("chat"),
        C.literal("talk to someone"),
        C.functionPointer("dotalk"),
        C.u32(C.i32((1 | 2))),
        0
    ],
    [
        C.u8(118),
        C.literal("chronicle"),
        C.literal("show journal of major events"),
        C.functionPointer("do_gamelog"),
        C.u32(C.i32((C.i32((1 | 2)) | 8))),
        0
    ],
    [C.u8(99), C.literal("close"), C.literal("close a door"), C.functionPointer("doclose"), C.u32(0), 0],
    [
        C.u8((C.i32(((67) - 128)))),
        C.literal("conduct"),
        C.literal("list voluntary challenges you have maintained"),
        C.functionPointer("doconduct"),
        C.u32(C.i32((C.i32((1 | 2)) | 8))),
        0
    ],
    [
        C.u8(0),
        C.literal("debugfuzzer"),
        C.literal("start the fuzz tester"),
        C.functionPointer("wiz_fuzzer"),
        C.u32(C.i32((C.i32((1 | 4)) | 32))),
        0
    ],
    [
        C.u8((C.i32(((100) - 128)))),
        C.literal("dip"),
        C.literal("dip an object into something"),
        C.functionPointer("dodip"),
        C.u32(C.i32((2 | 128))),
        0
    ],
    [C.u8(62), C.literal("down"), C.literal("go down a staircase"), C.functionPointer("dodown"), C.u32(128), 0],
    [C.u8(100), C.literal("drop"), C.literal("drop an item"), C.functionPointer("dodrop"), C.u32(0), 0],
    [
        C.u8(68),
        C.literal("droptype"),
        C.literal("drop specific item types"),
        C.functionPointer("doddrop"),
        C.u32(0),
        0
    ],
    [C.u8(101), C.literal("eat"), C.literal("eat something"), C.functionPointer("doeat"), C.u32(128), 0],
    [
        C.u8(69),
        C.literal("engrave"),
        C.literal("engrave writing on the floor"),
        C.functionPointer("doengrave"),
        C.u32(0),
        0
    ],
    [
        C.u8((C.i32(((101) - 128)))),
        C.literal("enhance"),
        C.literal("advance or check weapon and spell skills"),
        C.functionPointer("enhance_weapon_skill"),
        C.u32(C.i32((C.i32((1 | 2)) | 8))),
        0
    ],
    [
        C.u8((C.i32(((88) - 128)))),
        C.literal("exploremode"),
        C.literal("enter explore (discovery) mode"),
        C.functionPointer("enter_explore_mode"),
        C.u32(C.i32((C.i32((1 | 8)) | 32))),
        0
    ],
    [
        C.u8(70),
        C.literal("fight"),
        C.literal("prefix: force fight even if you don't see a monster"),
        C.functionPointer("do_fight"),
        C.u32(512),
        0
    ],
    [
        C.u8(102),
        C.literal("fire"),
        C.literal("fire ammunition from quiver"),
        C.functionPointer("dofire"),
        C.u32(0),
        0
    ],
    [
        C.u8((C.i32(((102) - 128)))),
        C.literal("force"),
        C.literal("force a lock"),
        C.functionPointer("doforce"),
        C.u32(2),
        0
    ],
    [
        C.u8((C.i32(((103) - 128)))),
        C.literal("genocided"),
        C.literal("list monsters that have been genocided or become extinct"),
        C.functionPointer("dogenocided"),
        C.u32(C.i32((C.i32((C.i32((1 | 2)) | 8)) | 128))),
        0
    ],
    [
        C.u8(59),
        C.literal("glance"),
        C.literal("show what type of thing a map symbol corresponds to"),
        C.functionPointer("doquickwhatis"),
        C.u32(C.i32((1 | 8))),
        0
    ],
    [
        C.u8(63),
        C.literal("help"),
        C.literal("give a help message"),
        C.functionPointer("dohelp"),
        C.u32(C.i32((1 | 8))),
        0
    ],
    [
        C.u8(0),
        C.literal("herecmdmenu"),
        C.literal("show menu of commands you can do here"),
        C.functionPointer("doherecmdmenu"),
        C.u32(C.i32((C.i32((1 | 2)) | 8))),
        0
    ],
    [
        C.u8(0),
        C.literal("history"),
        C.literal("show a summary of the game's development"),
        C.functionPointer("dohistory"),
        C.u32(C.i32((C.i32((1 | 2)) | 8))),
        0
    ],
    [
        C.u8(105),
        C.literal("inventory"),
        C.literal("show your inventory"),
        C.functionPointer("ddoinv"),
        C.u32(C.i32((1 | 8))),
        0
    ],
    [
        C.u8(73),
        C.literal("inventtype"),
        C.literal("show inventory of one specific item class"),
        C.functionPointer("dotypeinv"),
        C.u32(C.i32((1 | 8))),
        0
    ],
    [
        C.u8((C.i32(((105) - 128)))),
        C.literal("invoke"),
        C.literal("invoke an object's special powers"),
        C.functionPointer("doinvoke"),
        C.u32(C.i32((1 | 2))),
        0
    ],
    [
        C.u8((C.i32(((106) - 128)))),
        C.literal("jump"),
        C.literal("jump to another location"),
        C.functionPointer("dojump"),
        C.u32(2),
        0
    ],
    [
        C.u8((C.i32((31 & (100))))),
        C.literal("kick"),
        C.literal("kick something"),
        C.functionPointer("dokick"),
        C.u32(0),
        0
    ],
    [
        C.u8(92),
        C.literal("known"),
        C.literal("show what object types have been discovered"),
        C.functionPointer("dodiscovered"),
        C.u32(C.i32((C.i32((1 | 8)) | 128))),
        0
    ],
    [
        C.u8(96),
        C.literal("knownclass"),
        C.literal("show discovered types for one class of objects"),
        C.functionPointer("doclassdisco"),
        C.u32(C.i32((C.i32((1 | 8)) | 128))),
        0
    ],
    [
        C.u8(0),
        C.literal("levelchange"),
        C.literal("change experience level"),
        C.functionPointer("wiz_level_change"),
        C.u32(C.i32((C.i32((1 | 2)) | 4))),
        0
    ],
    [
        C.u8(0),
        C.literal("lightsources"),
        C.literal("show mobile light sources"),
        C.functionPointer("wiz_light_sources"),
        C.u32(C.i32((C.i32((1 | 2)) | 4))),
        0
    ],
    [C.u8(58), C.literal("look"), C.literal("look at what is here"), C.functionPointer("dolook"), C.u32(1), 0],
    [
        C.u8(0),
        C.literal("lookaround"),
        C.literal("describe what you can see"),
        C.functionPointer("dolookaround"),
        C.u32(C.i32((1 | 8))),
        0
    ],
    [
        C.u8((C.i32(((108) - 128)))),
        C.literal("loot"),
        C.literal("loot a box on the floor"),
        C.functionPointer("doloot"),
        C.u32(C.i32((2 | 128))),
        0
    ],
    [
        C.u8(0),
        C.literal("migratemons"),
        C.literal("show migrating monsters and migrate N random ones"),
        C.functionPointer("wiz_migrate_mons"),
        C.u32(C.i32((C.i32((1 | 2)) | 4))),
        0
    ],
    [
        C.u8((C.i32(((109) - 128)))),
        C.literal("monster"),
        C.literal("use monster's special ability"),
        C.functionPointer("domonability"),
        C.u32(C.i32((1 | 2))),
        0
    ],
    [
        C.u8((C.i32(((110) - 128)))),
        C.literal("name"),
        C.literal("same as call; name a monster or object or object type"),
        C.functionPointer("docallcmd"),
        C.u32(C.i32((C.i32((1 | 2)) | 8))),
        0
    ],
    [
        C.u8((C.i32(((111) - 128)))),
        C.literal("offer"),
        C.literal("offer a sacrifice to the gods"),
        C.functionPointer("dosacrifice"),
        C.u32(C.i32((2 | 128))),
        0
    ],
    [C.u8(111), C.literal("open"), C.literal("open a door"), C.functionPointer("doopen"), C.u32(0), 0],
    [
        C.u8(79),
        C.literal("options"),
        C.literal("show option settings"),
        C.functionPointer("doset_simple"),
        C.u32(C.i32((C.i32((1 | 8)) | 128))),
        0
    ],
    [
        C.u8(0),
        C.literal("optionsfull"),
        C.literal("show all option settings, possibly change them"),
        C.functionPointer("doset"),
        C.u32(C.i32((C.i32((1 | 8)) | 128))),
        0
    ],
    [
        C.u8((C.i32((31 & (111))))),
        C.literal("overview"),
        C.literal("show a summary of the explored dungeon"),
        C.functionPointer("dooverview"),
        C.u32(C.i32((C.i32((C.i32((1 | 2)) | 8)) | 128))),
        0
    ],
    [
        C.u8(0),
        C.literal("panic"),
        C.literal("test panic routine (fatal to game)"),
        C.functionPointer("wiz_panic"),
        C.u32(C.i32((C.i32((1 | 2)) | 4))),
        0
    ],
    [
        C.u8(112),
        C.literal("pay"),
        C.literal("pay your shopping bill"),
        C.functionPointer("dopay"),
        C.u32(128),
        0
    ],
    [
        C.u8(124),
        C.literal("perminv"),
        C.literal("scroll persistent inventory display"),
        C.functionPointer("doperminv"),
        C.u32(C.i32((C.i32((1 | 8)) | 32))),
        0
    ],
    [
        C.u8(44),
        C.literal("pickup"),
        C.literal("pick up things at the current location"),
        C.functionPointer("dopickup"),
        C.u32(128),
        0
    ],
    [
        C.u8(0),
        C.literal("polyself"),
        C.literal("polymorph self"),
        C.functionPointer("wiz_polyself"),
        C.u32(C.i32((C.i32((1 | 2)) | 4))),
        0
    ],
    [
        C.u8((C.i32(((112) - 128)))),
        C.literal("pray"),
        C.literal("pray to the gods for help"),
        C.functionPointer("dopray"),
        C.u32(C.i32((1 | 2))),
        0
    ],
    [
        C.u8((C.i32((31 & (112))))),
        C.literal("prevmsg"),
        C.literal("view recent game messages"),
        C.functionPointer("doprev_message"),
        C.u32(C.i32((C.i32((1 | 8)) | 4096))),
        0
    ],
    [
        C.u8(80),
        C.literal("puton"),
        C.literal("put on an accessory (ring, amulet, etc)"),
        C.functionPointer("doputon"),
        C.u32(0),
        0
    ],
    [
        C.u8(113),
        C.literal("quaff"),
        C.literal("quaff (drink) something"),
        C.functionPointer("dodrink"),
        C.u32(128),
        0
    ],
    [
        C.u8(0),
        C.literal("quit"),
        C.literal("exit without saving current game"),
        C.functionPointer("done2"),
        C.u32(C.i32((C.i32((C.i32((1 | 2)) | 8)) | 32))),
        0
    ],
    [
        C.u8(81),
        C.literal("quiver"),
        C.literal("select ammunition for quiver"),
        C.functionPointer("dowieldquiver"),
        C.u32(0),
        0
    ],
    [
        C.u8(114),
        C.literal("read"),
        C.literal("read a scroll or spellbook"),
        C.functionPointer("doread"),
        C.u32(0),
        0
    ],
    [C.u8(0), C.literal("redo"), C.literal("take back an undo"), C.functionPointer("doredo"), C.u32(1 | 8), 0],
    [
        C.u8((C.i32((31 & (114))))),
        C.literal("redraw"),
        C.literal("redraw screen"),
        C.functionPointer("doredraw"),
        C.u32(C.i32((C.i32((1 | 8)) | 4096))),
        0
    ],
    [
        C.u8(82),
        C.literal("remove"),
        C.literal("remove an accessory (ring, amulet, etc)"),
        C.functionPointer("doremring"),
        C.u32(0),
        0
    ],
    [
        C.u8((C.i32((31 & (97))))),
        C.literal("repeat"),
        C.literal("repeat a previous command"),
        C.functionPointer("do_repeat"),
        C.u32(C.i32((1 | 8))),
        0
    ],
    [
        C.u8(109),
        C.literal("reqmenu"),
        C.literal("prefix: request menu or modify command"),
        C.functionPointer("do_reqmenu"),
        C.u32(512),
        0
    ],
    [
        C.u8((C.i32((31 & (95))))),
        C.literal("retravel"),
        C.literal("travel to previously selected travel location"),
        C.functionPointer("dotravel_target"),
        C.u32(0),
        0
    ],
    [
        C.u8((C.i32(((82) - 128)))),
        C.literal("ride"),
        C.literal("mount or dismount a saddled steed"),
        C.functionPointer("doride"),
        C.u32(2),
        0
    ],
    [
        C.u8((C.i32(((114) - 128)))),
        C.literal("rub"),
        C.literal("rub a lamp or a stone"),
        C.functionPointer("dorub"),
        C.u32(2),
        0
    ],
    [
        C.u8(71),
        C.literal("run"),
        C.literal("prefix: run until something interesting is seen"),
        C.functionPointer("do_run"),
        C.u32(512),
        0
    ],
    [
        C.u8(103),
        C.literal("rush"),
        C.literal("prefix: rush until something interesting is seen"),
        C.functionPointer("do_rush"),
        C.u32(512),
        0
    ],
    [
        C.u8(83),
        C.literal("save"),
        C.literal("save the game and exit"),
        C.functionPointer("dosave"),
        C.u32(C.i32((C.i32((1 | 8)) | 32))),
        0
    ],
    [
        C.u8(0),
        C.literal("saveoptions"),
        C.literal("save the game configuration"),
        C.functionPointer("do_write_config_file"),
        C.u32(C.i32((C.i32((1 | 8)) | 32))),
        0
    ],
    [
        C.u8(115),
        C.literal("search"),
        C.literal("search for traps and secret doors"),
        C.functionPointer("dosearch"),
        C.u32(C.i32((1 | 128))),
        C.literal("searching")
    ],
    [
        C.u8(42),
        C.literal("seeall"),
        C.literal("show all equipment in use"),
        C.functionPointer("doprinuse"),
        C.u32(C.i32((C.i32((1 | 8)) | 128))),
        0
    ],
    [
        C.u8(C.AMULET_SYM),
        C.literal("seeamulet"),
        C.literal("show the amulet currently worn"),
        C.functionPointer("dopramulet"),
        C.u32(C.i32((C.i32((1 | 8)) | 128))),
        0
    ],
    [
        C.u8(C.ARMOR_SYM),
        C.literal("seearmor"),
        C.literal("show the armor currently worn"),
        C.functionPointer("doprarm"),
        C.u32(C.i32((C.i32((1 | 8)) | 128))),
        0
    ],
    [
        C.u8(C.RING_SYM),
        C.literal("seerings"),
        C.literal("show the ring(s) currently worn"),
        C.functionPointer("doprring"),
        C.u32(C.i32((C.i32((1 | 8)) | 128))),
        0
    ],
    [
        C.u8(C.TOOL_SYM),
        C.literal("seetools"),
        C.literal("show the tools currently in use"),
        C.functionPointer("doprtool"),
        C.u32(C.i32((C.i32((1 | 8)) | 128))),
        0
    ],
    [
        C.u8(C.WEAPON_SYM),
        C.literal("seeweapon"),
        C.literal("show the weapon currently wielded"),
        C.functionPointer("doprwep"),
        C.u32(C.i32((C.i32((1 | 8)) | 128))),
        0
    ],
    [
        C.u8(33),
        C.literal("shell"),
        C.literal("leave game to enter a sub-shell ('exit' to come back)"),
        C.functionPointer("dosh_core"),
        C.u32((C.i32((C.i32((1 | 8)) | 32)))),
        0
    ],
    [
        C.u8(C.GOLD_SYM),
        C.literal("showgold"),
        C.literal("show gold, possibly shop credit or debt"),
        C.functionPointer("doprgold"),
        C.u32(C.i32((C.i32((1 | 8)) | 128))),
        0
    ],
    [
        C.u8(C.SPBOOK_SYM),
        C.literal("showspells"),
        C.literal("list and reorder known spells"),
        C.functionPointer("dovspell"),
        C.u32(C.i32((1 | 8))),
        0
    ],
    [
        C.u8(94),
        C.literal("showtrap"),
        C.literal("describe an adjacent, discovered trap"),
        C.functionPointer("doidtrap"),
        C.u32(C.i32((1 | 8))),
        0
    ],
    [
        C.u8((C.i32(((115) - 128)))),
        C.literal("sit"),
        C.literal("sit down"),
        C.functionPointer("dosit"),
        C.u32(2),
        0
    ],
    [
        C.u8(0),
        C.literal("stats"),
        C.literal("show memory statistics"),
        C.functionPointer("wiz_show_stats"),
        C.u32(C.i32((C.i32((1 | 2)) | 4))),
        0
    ],
    [
        C.u8((C.i32((31 & (122))))),
        C.literal("suspend"),
        C.literal("push game to background ('fg' to come back)"),
        C.functionPointer("dosuspend_core"),
        C.u32((C.i32((C.i32((1 | 8)) | 32)))),
        0
    ],
    [
        C.u8(120),
        C.literal("swap"),
        C.literal("swap wielded and secondary weapons"),
        C.functionPointer("doswapweapon"),
        C.u32(0),
        0
    ],
    [
        C.u8(84),
        C.literal("takeoff"),
        C.literal("take off one piece of armor"),
        C.functionPointer("dotakeoff"),
        C.u32(0),
        0
    ],
    [
        C.u8(65),
        C.literal("takeoffall"),
        C.literal("remove all armor"),
        C.functionPointer("doddoremarm"),
        C.u32(0),
        0
    ],
    [
        C.u8((C.i32((31 & (116))))),
        C.literal("teleport"),
        C.literal("teleport around the level"),
        C.functionPointer("dotelecmd"),
        C.u32(C.i32((1 | 128))),
        0
    ],
    [
        C.u8(127),
        C.literal("terrain"),
        C.literal("view map without monsters or objects obstructing it"),
        C.functionPointer("doterrain"),
        C.u32(C.i32((C.i32((1 | 8)) | 2))),
        0
    ],
    [
        C.u8(0),
        C.literal("therecmdmenu"),
        C.literal("menu of commands you can do from here to adjacent spot"),
        C.functionPointer("dotherecmdmenu"),
        C.u32(C.i32((C.i32((2 | 8)) | 2048))),
        0
    ],
    [C.u8(116), C.literal("throw"), C.literal("throw something"), C.functionPointer("dothrow"), C.u32(0), 0],
    [
        C.u8(0),
        C.literal("timeout"),
        C.literal("look at timeout queue and hero's timed intrinsics"),
        C.functionPointer("wiz_timeout_queue"),
        C.u32(C.i32((C.i32((1 | 2)) | 4))),
        0
    ],
    [
        C.u8((C.i32(((84) - 128)))),
        C.literal("tip"),
        C.literal("empty a container"),
        C.functionPointer("dotip"),
        C.u32(C.i32((2 | 128))),
        0
    ],
    [
        C.u8(0),
        C.literal("toggle"),
        C.literal("toggle boolean option"),
        C.functionPointer("dotoggleoption"),
        C.u32(C.i32((C.i32((1 | 8)) | 16384))),
        0
    ],
    [
        C.u8(95),
        C.literal("travel"),
        C.literal("travel to a specific location on the map"),
        C.functionPointer("dotravel"),
        C.u32(128),
        0
    ],
    [
        C.u8((C.i32(((116) - 128)))),
        C.literal("turn"),
        C.literal("turn undead away"),
        C.functionPointer("doturn"),
        C.u32(C.i32((1 | 2))),
        0
    ],
    [
        C.u8(88),
        C.literal("twoweapon"),
        C.literal("toggle two-weapon combat"),
        C.functionPointer("dotwoweapon"),
        C.u32(0),
        0
    ],
    [C.u8(0), C.literal("undo"), C.literal("take back the last move"), C.functionPointer("doundo"), C.u32(1 | 8), 0],
    [
        C.u8((C.i32(((117) - 128)))),
        C.literal("untrap"),
        C.literal("untrap something"),
        C.functionPointer("dountrap"),
        C.u32(2),
        0
    ],
    [C.u8(60), C.literal("up"), C.literal("go up a staircase"), C.functionPointer("doup"), C.u32(128), 0],
    [
        C.u8((C.i32(((86) - 128)))),
        C.literal("vanquished"),
        C.literal("list vanquished monsters"),
        C.functionPointer("dovanquished"),
        C.u32(C.i32((C.i32((C.i32((1 | 2)) | 8)) | 128))),
        0
    ],
    [
        C.u8((C.i32(((118) - 128)))),
        C.literal("version"),
        C.literal("list compile time options for this version of NetHack"),
        C.functionPointer("doextversion"),
        C.u32(C.i32((C.i32((1 | 2)) | 8))),
        0
    ],
    [
        C.u8(86),
        C.literal("versionshort"),
        C.literal("show version and date+time program was built"),
        C.functionPointer("doversion"),
        C.u32(C.i32((C.i32((1 | 8)) | 128))),
        0
    ],
    [
        C.u8(0),
        C.literal("vision"),
        C.literal("show vision array"),
        C.functionPointer("wiz_show_vision"),
        C.u32(C.i32((C.i32((1 | 2)) | 4))),
        0
    ],
    [
        C.u8(46),
        C.literal("wait"),
        C.literal("rest one move while doing nothing"),
        C.functionPointer("donull"),
        C.u32(C.i32((1 | 128))),
        C.literal("waiting")
    ],
    [C.u8(87), C.literal("wear"), C.literal("wear a piece of armor"), C.functionPointer("dowear"), C.u32(0), 0],
    [
        C.u8(38),
        C.literal("whatdoes"),
        C.literal("tell what a command does"),
        C.functionPointer("dowhatdoes"),
        C.u32(C.i32((1 | 8))),
        0
    ],
    [
        C.u8(47),
        C.literal("whatis"),
        C.literal("show what type of thing a symbol corresponds to"),
        C.functionPointer("dowhatis"),
        C.u32(C.i32((1 | 8))),
        0
    ],
    [
        C.u8(119),
        C.literal("wield"),
        C.literal("wield (put in use) a weapon"),
        C.functionPointer("dowield"),
        C.u32(0),
        0
    ],
    [
        C.u8((C.i32(((119) - 128)))),
        C.literal("wipe"),
        C.literal("wipe off your face"),
        C.functionPointer("dowipe"),
        C.u32(2),
        0
    ],
    [
        C.u8(0),
        C.literal("wizborn"),
        C.literal("show stats of monsters created"),
        C.functionPointer("doborn"),
        C.u32(C.i32((1 | 4))),
        0
    ],
    [
        C.u8(0),
        C.literal("wizbury"),
        C.literal("bury objs under and around you"),
        C.functionPointer("wiz_debug_cmd_bury"),
        C.u32(C.i32((C.i32((1 | 2)) | 4))),
        0
    ],
    [
        C.u8(0),
        C.literal("wizcast"),
        C.literal("cast any spell"),
        C.functionPointer("dowizcast"),
        C.u32(C.i32((1 | 4))),
        0
    ],
    [
        C.u8(0),
        C.literal("wizcustom"),
        C.literal("show customized glyphs"),
        C.functionPointer("wiz_custom"),
        C.u32(C.i32((C.i32((1 | 4)) | 32))),
        0
    ],
    [
        C.u8((C.i32((31 & (101))))),
        C.literal("wizdetect"),
        C.literal("reveal hidden things within a small radius"),
        C.functionPointer("wiz_detect"),
        C.u32(C.i32((1 | 4))),
        0
    ],
    [
        C.u8(0),
        C.literal("wizdispmacros"),
        C.literal("validate the display macro ranges"),
        C.functionPointer("wiz_display_macros"),
        C.u32(C.i32((C.i32((1 | 2)) | 4))),
        0
    ],
    [
        C.u8(0),
        C.literal("wizfliplevel"),
        C.literal("flip the level"),
        C.functionPointer("wiz_flip_level"),
        C.u32(C.i32((1 | 4))),
        0
    ],
    [
        C.u8((C.i32((31 & (103))))),
        C.literal("wizgenesis"),
        C.literal("create a monster"),
        C.functionPointer("wiz_genesis"),
        C.u32(C.i32((1 | 4))),
        0
    ],
    [
        C.u8((C.i32((31 & (105))))),
        C.literal("wizidentify"),
        C.literal("identify all items in inventory"),
        C.functionPointer("wiz_identify"),
        C.u32(C.i32((1 | 4))),
        0
    ],
    [
        C.u8(0),
        C.literal("wizintrinsic"),
        C.literal("set an intrinsic"),
        C.functionPointer("wiz_intrinsic"),
        C.u32(C.i32((C.i32((1 | 2)) | 4))),
        0
    ],
    [
        C.u8(0),
        C.literal("wizkill"),
        C.literal("slay a monster"),
        C.functionPointer("wiz_kill"),
        C.u32((C.i32((C.i32((C.i32((C.i32((1 | 2)) | 4)) | 128)) | 32)))),
        0
    ],
    [
        C.u8((C.i32((31 & (118))))),
        C.literal("wizlevelport"),
        C.literal("teleport to another level"),
        C.functionPointer("wiz_level_tele"),
        C.u32(C.i32((C.i32((1 | 4)) | 128))),
        0
    ],
    [
        C.u8(0),
        C.literal("wizloaddes"),
        C.literal("load and execute a des-file lua script"),
        C.functionPointer("wiz_load_splua"),
        C.u32(C.i32((C.i32((1 | 4)) | 32))),
        0
    ],
    [
        C.u8(0),
        C.literal("wizloadlua"),
        C.literal("load and execute a lua script"),
        C.functionPointer("wiz_load_lua"),
        C.u32(C.i32((C.i32((1 | 4)) | 32))),
        0
    ],
    [
        C.u8(0),
        C.literal("wizobjprobs"),
        C.literal("list object generation probabilities"),
        C.functionPointer("wiz_objprobs"),
        C.u32(C.i32((1 | 4))),
        0
    ],
    [
        C.u8(0),
        C.literal("wizmakemap"),
        C.literal("recreate the current level"),
        C.functionPointer("wiz_makemap"),
        C.u32(C.i32((1 | 4))),
        0
    ],
    [
        C.u8((C.i32((31 & (102))))),
        C.literal("wizmap"),
        C.literal("map the level"),
        C.functionPointer("wiz_map"),
        C.u32(C.i32((1 | 4))),
        0
    ],
    [
        C.u8(0),
        C.literal("wizmondiff"),
        C.literal("validate the difficulty ratings of monsters"),
        C.functionPointer("wiz_mon_diff"),
        C.u32(C.i32((C.i32((1 | 2)) | 4))),
        0
    ],
    [
        C.u8(0),
        C.literal("wizrumorcheck"),
        C.literal("verify rumor boundaries"),
        C.functionPointer("wiz_rumor_check"),
        C.u32(C.i32((C.i32((1 | 2)) | 4))),
        0
    ],
    [
        C.u8(0),
        C.literal("wizseenv"),
        C.literal("show map locations' seen vectors"),
        C.functionPointer("wiz_show_seenv"),
        C.u32(C.i32((C.i32((1 | 2)) | 4))),
        0
    ],
    [
        C.u8(0),
        C.literal("wizshownhuuid"),
        C.literal("show NHUUID for this game"),
        C.functionPointer("wiz_show_nhuuid"),
        C.u32(C.i32((2 | 4))),
        0
    ],
    [
        C.u8(0),
        C.literal("wizsmell"),
        C.literal("smell monster"),
        C.functionPointer("wiz_smell"),
        C.u32(C.i32((C.i32((1 | 2)) | 4))),
        0
    ],
    [
        C.u8(0),
        C.literal("wiztelekinesis"),
        C.literal("telekinesis"),
        C.functionPointer("wiz_telekinesis"),
        C.u32(C.i32((C.i32((1 | 2)) | 4))),
        0
    ],
    [
        C.u8(0),
        C.literal("wizwhere"),
        C.literal("show locations of special levels"),
        C.functionPointer("wiz_where"),
        C.u32(C.i32((C.i32((1 | 2)) | 4))),
        0
    ],
    [
        C.u8((C.i32((31 & (119))))),
        C.literal("wizwish"),
        C.literal("wish for something"),
        C.functionPointer("wiz_wish"),
        C.u32(C.i32((C.i32((1 | 128)) | 4))),
        0
    ],
    [
        C.u8(0),
        C.literal("wmode"),
        C.literal("show wall modes"),
        C.functionPointer("wiz_show_wmodes"),
        C.u32(C.i32((C.i32((1 | 2)) | 4))),
        0
    ],
    [C.u8(122), C.literal("zap"), C.literal("zap a wand"), C.functionPointer("dozap"), C.u32(0), 0],
    [
        C.u8(0),
        C.literal("movewest"),
        C.literal("move west (screen left)"),
        C.functionPointer("do_move_west"),
        C.u32(C.i32((1024 | (C.i32((128 | 256)))))),
        0
    ],
    [
        C.u8(0),
        C.literal("movenorthwest"),
        C.literal("move northwest (screen upper left)"),
        C.functionPointer("do_move_northwest"),
        C.u32(C.i32((1024 | (C.i32((128 | 256)))))),
        0
    ],
    [
        C.u8(0),
        C.literal("movenorth"),
        C.literal("move north (screen up)"),
        C.functionPointer("do_move_north"),
        C.u32(C.i32((1024 | (C.i32((128 | 256)))))),
        0
    ],
    [
        C.u8(0),
        C.literal("movenortheast"),
        C.literal("move northeast (screen upper right)"),
        C.functionPointer("do_move_northeast"),
        C.u32(C.i32((1024 | (C.i32((128 | 256)))))),
        0
    ],
    [
        C.u8(0),
        C.literal("moveeast"),
        C.literal("move east (screen right)"),
        C.functionPointer("do_move_east"),
        C.u32(C.i32((1024 | (C.i32((128 | 256)))))),
        0
    ],
    [
        C.u8(0),
        C.literal("movesoutheast"),
        C.literal("move southeast (screen lower right)"),
        C.functionPointer("do_move_southeast"),
        C.u32(C.i32((1024 | (C.i32((128 | 256)))))),
        0
    ],
    [
        C.u8(0),
        C.literal("movesouth"),
        C.literal("move south (screen down)"),
        C.functionPointer("do_move_south"),
        C.u32(C.i32((1024 | (C.i32((128 | 256)))))),
        0
    ],
    [
        C.u8(0),
        C.literal("movesouthwest"),
        C.literal("move southwest (screen lower left)"),
        C.functionPointer("do_move_southwest"),
        C.u32(C.i32((1024 | (C.i32((128 | 256)))))),
        0
    ],
    [
        C.u8(0),
        C.literal("rushwest"),
        C.literal("rush west (screen left)"),
        C.functionPointer("do_rush_west"),
        C.u32(C.i32((1024 | 128))),
        0
    ],
    [
        C.u8(0),
        C.literal("rushnorthwest"),
        C.literal("rush northwest (screen upper left)"),
        C.functionPointer("do_rush_northwest"),
        C.u32(C.i32((1024 | 128))),
        0
    ],
    [
        C.u8(0),
        C.literal("rushnorth"),
        C.literal("rush north (screen up)"),
        C.functionPointer("do_rush_north"),
        C.u32(C.i32((1024 | 128))),
        0
    ],
    [
        C.u8(0),
        C.literal("rushnortheast"),
        C.literal("rush northeast (screen upper right)"),
        C.functionPointer("do_rush_northeast"),
        C.u32(C.i32((1024 | 128))),
        0
    ],
    [
        C.u8(0),
        C.literal("rusheast"),
        C.literal("rush east (screen right)"),
        C.functionPointer("do_rush_east"),
        C.u32(C.i32((1024 | 128))),
        0
    ],
    [
        C.u8(0),
        C.literal("rushsoutheast"),
        C.literal("rush southeast (screen lower right)"),
        C.functionPointer("do_rush_southeast"),
        C.u32(C.i32((1024 | 128))),
        0
    ],
    [
        C.u8(0),
        C.literal("rushsouth"),
        C.literal("rush south (screen down)"),
        C.functionPointer("do_rush_south"),
        C.u32(C.i32((1024 | 128))),
        0
    ],
    [
        C.u8(0),
        C.literal("rushsouthwest"),
        C.literal("rush southwest (screen lower left)"),
        C.functionPointer("do_rush_southwest"),
        C.u32(C.i32((1024 | 128))),
        0
    ],
    [
        C.u8(0),
        C.literal("runwest"),
        C.literal("run west (screen left)"),
        C.functionPointer("do_run_west"),
        C.u32(C.i32((1024 | 128))),
        0
    ],
    [
        C.u8(0),
        C.literal("runnorthwest"),
        C.literal("run northwest (screen upper left)"),
        C.functionPointer("do_run_northwest"),
        C.u32(C.i32((1024 | 128))),
        0
    ],
    [
        C.u8(0),
        C.literal("runnorth"),
        C.literal("run north (screen up)"),
        C.functionPointer("do_run_north"),
        C.u32(C.i32((1024 | 128))),
        0
    ],
    [
        C.u8(0),
        C.literal("runnortheast"),
        C.literal("run northeast (screen upper right)"),
        C.functionPointer("do_run_northeast"),
        C.u32(C.i32((1024 | 128))),
        0
    ],
    [
        C.u8(0),
        C.literal("runeast"),
        C.literal("run east (screen right)"),
        C.functionPointer("do_run_east"),
        C.u32(C.i32((1024 | 128))),
        0
    ],
    [
        C.u8(0),
        C.literal("runsoutheast"),
        C.literal("run southeast (screen lower right)"),
        C.functionPointer("do_run_southeast"),
        C.u32(C.i32((1024 | 128))),
        0
    ],
    [
        C.u8(0),
        C.literal("runsouth"),
        C.literal("run south (screen down)"),
        C.functionPointer("do_run_south"),
        C.u32(C.i32((1024 | 128))),
        0
    ],
    [
        C.u8(0),
        C.literal("runsouthwest"),
        C.literal("run southwest (screen lower left)"),
        C.functionPointer("do_run_southwest"),
        C.u32(C.i32((1024 | 128))),
        0
    ],
    [C.u8(0), C.literal("clicklook"), 0, C.functionPointer("doclicklook"), C.u32(C.i32((64 | 2048))), 0],
    [C.u8(0), C.literal("mouseaction"), 0, C.functionPointer("domouseaction"), C.u32(C.i32((64 | 2048))), 0],
    [C.u8(0), C.literal("altadjust"), 0, C.functionPointer("adjust_split"), C.u32(64), 0],
    [C.u8(0), C.literal("altdip"), 0, C.functionPointer("dip_into"), C.u32(64), 0],
    [C.u8(0), C.literal("altbuy"), 0, C.functionPointer("ia_buy"), C.u32(64), 0],
    [C.u8(0), C.literal("alttakeoff"), 0, C.functionPointer("ia_dotakeoff"), C.u32(64), 0],
    [C.u8(0), C.literal("altunwield"), 0, C.functionPointer("remarm_swapwep"), C.u32(64), 0],
    [C.u8(0), 0, 0, C.functionPointer("donull"), C.u32(0), 0]
];
export const extcmdlist_length = C => C.i32((C.i32((C.u64((BigInt((C.sizes["struct ext_func_tab"] * 174)) / BigInt(C.sizes["struct ext_func_tab"]))))) - 1));

export default bindAddress(C => createNativeAddressNamespace(C, {extcmdlist, extcmdlist_length}));
