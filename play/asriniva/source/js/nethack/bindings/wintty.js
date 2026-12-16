import {isNativeValueReference} from '../native/value-records.js';
import {installNativeIntegerCasts} from '../native/execution.js';
import {createNativeWintty} from '../native/wintty.js';
import {createNativeScalarLocal} from '../native/scalar-local.js';
import * as CAdapter from '../../c-runtime/adapter-factories.js';
// WINTTY native pointer, layout and original C header representation only.
// All original window, menu, input and status policy remains in wintty.js.
import * as core from '../../ported/wintty.js';
import {withCEnvironment} from '../../c-runtime/context.js';
const schema = {"records":{"struct sinfo":{"resize_pending":{"type":"volatile int","bit":false},"getting_char":{"type":"volatile int","bit":false},"done_hup":{"type":"volatile int","bit":false},"in_role_selection":{"type":"int","bit":false},"gameover":{"type":"int","bit":false}},"struct instance_globals_t":{"tc_gbl_data":{"type":"struct tc_gbl_data","bit":false},"toplines":{"type":"char[300]","bit":false}},"struct tc_gbl_data":{"tc_LI":{"type":"int","bit":false},"tc_CO":{"type":"int","bit":false}},"struct DisplayDesc":{"rows":{"type":"short","bit":false},"cols":{"type":"short","bit":false},"toplin":{"type":"int","bit":false},"topl_utf8":{"type":"int","bit":false},"curx":{"type":"short","bit":false},"cury":{"type":"short","bit":false},"inmore":{"type":"int","bit":false},"inread":{"type":"int","bit":false},"intr":{"type":"int","bit":false},"dismiss_more":{"type":"char","bit":false},"color":{"type":"uint32","bit":false},"attrs":{"type":"int","bit":false},"mixed":{"type":"int","bit":false},"lastwin":{"type":"winid","bit":false},"rawprint":{"type":"int","bit":false},"colorflags":{"type":"uint32","bit":false},"framecolor":{"type":"uint32","bit":false}},"struct WinDesc":{"rows":{"type":"long","bit":false},"cols":{"type":"long","bit":false},"active":{"type":"boolean","bit":false},"cury":{"type":"long","bit":false},"type":{"type":"xint16","bit":false},"flags":{"type":"int","bit":false},"curx":{"type":"long","bit":false},"morestr":{"type":"char *","bit":false},"mlist":{"type":"tty_menu_item *","bit":false},"plist":{"type":"tty_menu_item **","bit":false},"npages":{"type":"long","bit":false},"plist_size":{"type":"long","bit":false},"nitems":{"type":"long","bit":false},"how":{"type":"short","bit":false},"mbehavior":{"type":"unsigned long","bit":false},"offx":{"type":"short","bit":false},"offy":{"type":"short","bit":false},"maxrow":{"type":"long","bit":false},"maxcol":{"type":"long","bit":false},"data":{"type":"char **","bit":false},"datlen":{"type":"short *","bit":false}},"struct instance_flags":{"window_inited":{"type":"boolean","bit":false},"wc2_statuslines":{"type":"int","bit":false},"wc2_selectsaved":{"type":"boolean","bit":false},"renameinprogress":{"type":"boolean","bit":false},"renameallowed":{"type":"boolean","bit":false},"cbreak":{"type":"boolean","bit":false},"raw_printed":{"type":"int","bit":false},"msg_history":{"type":"unsigned int","bit":false},"menuobjsyms":{"type":"int","bit":false},"use_menu_glyphs":{"type":"boolean","bit":false},"menu_overlay":{"type":"boolean","bit":false},"last_msg":{"type":"int","bit":false},"wc_eight_bit_input":{"type":"boolean","bit":false},"wc_color":{"type":"boolean","bit":false},"colorcount":{"type":"uint32_t","bit":false},"wc_hilite_pet":{"type":"boolean","bit":false},"wc2_petattr":{"type":"int","bit":false},"hilite_pile":{"type":"boolean","bit":false},"wizmgender":{"type":"boolean","bit":false},"wc_inverse":{"type":"boolean","bit":false},"debug_fuzzer":{"type":"xint8","bit":false},"term_gone":{"type":"boolean","bit":false},"wc2_hitpointbar":{"type":"boolean","bit":false},"hilite_delta":{"type":"long","bit":false}},"struct instance_globals_g":{"getposx":{"type":"coordxy","bit":false},"getposy":{"type":"coordxy","bit":false}},"struct you":{"ux":{"type":"coordxy","bit":false},"uy":{"type":"coordxy","bit":false}},"struct window_procs":{"wincap2":{"type":"unsigned long","bit":false},"name":{"type":"const char *","bit":false},"wp_id":{"type":"enum wp_ids","bit":false},"wincap":{"type":"unsigned long","bit":false},"has_color":{"type":"boolean[16]","bit":false},"win_init_nhwindows":{"type":"void (*)(int *, char **)","bit":false},"win_player_selection":{"type":"void (*)(void)","bit":false},"win_askname":{"type":"void (*)(void)","bit":false},"win_get_nh_event":{"type":"void (*)(void)","bit":false},"win_exit_nhwindows":{"type":"void (*)(const char *)","bit":false},"win_suspend_nhwindows":{"type":"void (*)(const char *)","bit":false},"win_resume_nhwindows":{"type":"void (*)(void)","bit":false},"win_create_nhwindow":{"type":"winid (*)(int)","bit":false},"win_clear_nhwindow":{"type":"void (*)(winid)","bit":false},"win_display_nhwindow":{"type":"void (*)(winid, boolean)","bit":false},"win_destroy_nhwindow":{"type":"void (*)(winid)","bit":false},"win_curs":{"type":"void (*)(winid, int, int)","bit":false},"win_putstr":{"type":"void (*)(winid, int, const char *)","bit":false},"win_putmixed":{"type":"void (*)(winid, int, const char *)","bit":false},"win_display_file":{"type":"void (*)(const char *, boolean)","bit":false},"win_start_menu":{"type":"void (*)(winid, unsigned long)","bit":false},"win_add_menu":{"type":"void (*)(winid, const glyph_info *, const union any *, char, char, int, int, const char *, unsigned int)","bit":false},"win_end_menu":{"type":"void (*)(winid, const char *)","bit":false},"win_select_menu":{"type":"int (*)(winid, int, struct mi **)","bit":false},"win_message_menu":{"type":"char (*)(char, int, const char *)","bit":false},"win_mark_synch":{"type":"void (*)(void)","bit":false},"win_wait_synch":{"type":"void (*)(void)","bit":false},"win_cliparound":{"type":"void (*)(int, int)","bit":false},"win_print_glyph":{"type":"void (*)(winid, coordxy, coordxy, const glyph_info *, const glyph_info *)","bit":false},"win_raw_print":{"type":"void (*)(const char *)","bit":false},"win_raw_print_bold":{"type":"void (*)(const char *)","bit":false},"win_nhgetch":{"type":"int (*)(void)","bit":false},"win_nh_poskey":{"type":"int (*)(coordxy *, coordxy *, int *)","bit":false},"win_nhbell":{"type":"void (*)(void)","bit":false},"win_doprev_message":{"type":"int (*)(void)","bit":false},"win_yn_function":{"type":"char (*)(const char *, const char *, char)","bit":false},"win_getlin":{"type":"void (*)(const char *, char *)","bit":false},"win_get_ext_cmd":{"type":"int (*)(void)","bit":false},"win_number_pad":{"type":"void (*)(int)","bit":false},"win_delay_output":{"type":"void (*)(void)","bit":false},"win_outrip":{"type":"void (*)(winid, int, time_t)","bit":false},"win_preference_update":{"type":"void (*)(const char *)","bit":false},"win_getmsghistory":{"type":"char *(*)(boolean)","bit":false},"win_putmsghistory":{"type":"void (*)(const char *, boolean)","bit":false},"win_status_init":{"type":"void (*)(void)","bit":false},"win_status_finish":{"type":"void (*)(void)","bit":false},"win_status_enablefield":{"type":"void (*)(int, const char *, const char *, boolean)","bit":false},"win_status_update":{"type":"void (*)(int, genericptr_t, int, int, int, unsigned long *)","bit":false},"win_can_suspend":{"type":"boolean (*)(void)","bit":false},"win_update_inventory":{"type":"void (*)(int)","bit":false},"win_ctrl_nhwindow":{"type":"win_request_info *(*)(winid, int, win_request_info *)","bit":false}},"struct instance_globals_saved_p":{"plname":{"type":"char[32]","bit":false}},"struct flag":{"standout":{"type":"boolean","bit":false},"debug":{"type":"boolean","bit":false}},"struct tty_mi":{"next":{"type":"struct tty_mi *","bit":false},"str":{"type":"char *","bit":false},"selected":{"type":"boolean","bit":false},"count":{"type":"long","bit":false},"attr":{"type":"int","bit":false},"color":{"type":"int","bit":false},"identifier":{"type":"anything","bit":false},"itemflags":{"type":"unsigned int","bit":false},"gselector":{"type":"char","bit":false},"selector":{"type":"char","bit":false},"glyphinfo":{"type":"glyph_info","bit":false}},"struct display_hints":{"botlx":{"type":"boolean","bit":false}},"union any":{"a_void":{"type":"genericptr_t","bit":false}},"struct glyphinfo":{"glyph":{"type":"int","bit":false},"gm":{"type":"glyph_map","bit":false},"ttychar":{"type":"int","bit":false},"framecolor":{"type":"uint32","bit":false}},"struct glyph_map_entry":{"sym":{"type":"struct classic_representation","bit":false},"glyphflags":{"type":"unsigned int","bit":false},"customcolor":{"type":"uint32","bit":false},"color256idx":{"type":"uint16","bit":false},"u":{"type":"struct unicode_representation *","bit":false}},"struct classic_representation":{"color":{"type":"int","bit":false}},"struct instance_globals_m":{"mapped_menu_cmds":{"type":"char[33]","bit":false}},"struct instance_globals_s":{"symset":{"type":"struct symsetentry[2]","bit":false}},"struct instance_globals_c":{"currentgraphics":{"type":"int","bit":false}},"struct symsetentry":{"handling":{"type":"enum symset_handling_types","bit":false}},"struct tc_lcl_data":{"tc_ND":{"type":"char *","bit":false},"tc_CM":{"type":"char *","bit":false},"tc_CD":{"type":"char *","bit":false},"tc_ul_hack":{"type":"boolean","bit":false}},"struct const_globals":{"zeroany":{"type":"const anything","bit":false}},"struct color_and_attr":{"attr":{"type":"int","bit":false},"color":{"type":"int","bit":false}},"struct mi":{"item":{"type":"anything","bit":false},"count":{"type":"long","bit":false}},"struct win_request_info_t":{"fromcore":{"type":"struct from_core","bit":false}},"struct from_core":{"menu_promptstyle":{"type":"color_attr","bit":false}},"struct unicode_representation":{"utf8str":{"type":"uint8 *","bit":false}},"struct tty_status_fields":{"idx":{"type":"int","bit":false},"color":{"type":"int","bit":false},"attr":{"type":"int","bit":false},"x":{"type":"int","bit":false},"y":{"type":"int","bit":false},"valid":{"type":"boolean","bit":false},"dirty":{"type":"boolean","bit":false},"redraw":{"type":"boolean","bit":false},"sanitycheck":{"type":"boolean","bit":false},"lth":{"type":"size_t","bit":false}},"struct conditions_t":{"mask":{"type":"long","bit":false},"text":{"type":"const char *[3]","bit":false}}},"globals":{"program_state":"struct sinfo","gt":"struct instance_globals_t","resize_mesg":"volatile int","ttyDisplay":"struct DisplayDesc *","wins":"struct WinDesc *[20]","BASE_WINDOW":"winid","iflags":"struct instance_flags","WIN_MAP":"winid","gg":"struct instance_globals_g","u":"struct you","WIN_STATUS":"winid","WIN_MESSAGE":"winid","clipping":"boolean","clipx":"int","clipy":"int","stdout":"FILE *const","obuf":"char[1024]","tty_procs":"struct window_procs","svp":"struct instance_globals_saved_p","morc":"char","flags":"struct flag","WIN_INVEN":"winid","winpanicstr":"const char[22]","erasing_tty_screen":"volatile int","disp":"struct display_hints","defmorestr":"char[9]","gm":"struct instance_globals_m","default_menu_cmds":"const char[12]","quitchars":"const char[]","gs":"struct instance_globals_s","gc":"struct instance_globals_c","tc_lcl_data":"struct tc_lcl_data","cg":"const struct const_globals","nul_glyphinfo":"const glyph_info","tty_menu_promptstyle":"color_attr","GFlag":"boolean","HE_resets_AS":"boolean","clipxmax":"int","clipymax":"int","calling_from_update_inventory":"boolean","stdin":"FILE *const","windowprocs":"volatile struct window_procs","fieldorder":"const enum statusfields (*)[19]","twolineorder":"const enum statusfields[3][19]","threelineorder":"const enum statusfields[3][19]","tty_status":"struct tty_status_fields[2][27]","tty_condition_bits":"long","hpbar_percent":"int","hpbar_crit_hp":"int","status_activefields":"boolean[27]","truncation_expected":"boolean","tty_colormasks":"unsigned long *","status_fieldfmt":"const char *[27]","status_vals":"char *[27]","dlvl_shrinklvl":"int","enc_shrinklvl":"int","enclev":"int","cond_shrinklvl":"int","windowdata_init":"boolean","do_field_opt":"int","conditions":"const struct conditions_t[30]","encvals":"const char *const[3][6]","cond_idx":"int[30]","finalx":"int[3][2]"},"aliases":{"__int128_t":"__int128","__uint128_t":"unsigned __int128","__NSConstantString":"struct __NSConstantString_tag","__externref_t":"__externref_t","__builtin_va_list":"void *","uintptr_t":"unsigned long","intptr_t":"long","int8_t":"signed char","int16_t":"short","int32_t":"int","int64_t":"long long","intmax_t":"long long","uint8_t":"unsigned char","uint16_t":"unsigned short","uint32_t":"unsigned int","uint64_t":"unsigned long long","uintmax_t":"unsigned long long","int_fast8_t":"signed char","int_fast64_t":"long long","int_least8_t":"signed char","int_least16_t":"short","int_least32_t":"int","int_least64_t":"long long","uint_fast8_t":"unsigned char","uint_fast64_t":"unsigned long long","uint_least8_t":"unsigned char","uint_least16_t":"unsigned short","uint_least32_t":"unsigned int","uint_least64_t":"unsigned long long","int_fast16_t":"int","int_fast32_t":"int","uint_fast16_t":"unsigned int","uint_fast32_t":"unsigned int","pid_t":"int","cc_t":"unsigned char","speed_t":"unsigned int","tcflag_t":"unsigned int","time_t":"long long","pthread_attr_t":"pthread_attr_t","size_t":"unsigned long","clock_t":"int","uid_t":"unsigned int","pthread_t":"struct __pthread *","sigset_t":"struct __sigset_t","stack_t":"struct sigaltstack","greg_t":"int","gregset_t":"int[19]","fpregset_t":"struct _fpstate *","mcontext_t":"mcontext_t","ucontext_t":"struct __ucontext","siginfo_t":"siginfo_t","sig_t":"void (*)(int)","sig_atomic_t":"int","ptrdiff_t":"long","wchar_t":"int","max_align_t":"max_align_t","__wasi_size_t":"unsigned long","__wasi_filesize_t":"unsigned long long","__wasi_timestamp_t":"unsigned long long","__wasi_clockid_t":"unsigned int","__wasi_errno_t":"unsigned short","__wasi_rights_t":"unsigned long long","__wasi_fd_t":"unsigned int","__wasi_iovec_t":"struct __wasi_iovec_t","__wasi_ciovec_t":"struct __wasi_ciovec_t","__wasi_filedelta_t":"long long","__wasi_whence_t":"unsigned char","__wasi_dircookie_t":"unsigned long long","__wasi_dirnamlen_t":"unsigned int","__wasi_inode_t":"unsigned long long","__wasi_filetype_t":"unsigned char","__wasi_dirent_t":"struct __wasi_dirent_t","__wasi_advice_t":"unsigned char","__wasi_fdflags_t":"unsigned short","__wasi_fdstat_t":"struct __wasi_fdstat_t","__wasi_device_t":"unsigned long long","__wasi_fstflags_t":"unsigned short","__wasi_lookupflags_t":"unsigned int","__wasi_oflags_t":"unsigned short","__wasi_linkcount_t":"unsigned long long","__wasi_filestat_t":"struct __wasi_filestat_t","__wasi_userdata_t":"unsigned long long","__wasi_eventtype_t":"unsigned char","__wasi_eventrwflags_t":"unsigned short","__wasi_event_fd_readwrite_t":"struct __wasi_event_fd_readwrite_t","__wasi_event_u_t":"union __wasi_event_u_t","__wasi_event_t":"struct __wasi_event_t","__wasi_subclockflags_t":"unsigned short","__wasi_subscription_clock_t":"struct __wasi_subscription_clock_t","__wasi_subscription_fd_readwrite_t":"struct __wasi_subscription_fd_readwrite_t","__wasi_subscription_u_t":"union __wasi_subscription_u_t","__wasi_subscription_t":"struct __wasi_subscription_t","__wasi_exitcode_t":"unsigned int","__wasi_signal_t":"unsigned char","__wasi_riflags_t":"unsigned short","__wasi_roflags_t":"unsigned short","__wasi_siflags_t":"unsigned short","__wasi_sdflags_t":"unsigned char","__wasi_preopentype_t":"unsigned char","__wasi_prestat_dir_t":"struct __wasi_prestat_dir_t","__wasi_prestat_u_t":"union __wasi_prestat_u_t","__wasi_prestat_t":"struct __wasi_prestat_t","ssize_t":"long","off_t":"long long","gid_t":"unsigned int","useconds_t":"unsigned int","regoff_t":"long","regex_t":"struct re_pattern_buffer","regmatch_t":"regmatch_t","teleport_native_regex_t":"teleport_native_regex_t","genericptr_t":"void *","schar":"signed char","uchar":"unsigned char","va_list":"void *","__isoc_va_list":"void *","FILE":"struct _IO_FILE","fpos_t":"union _G_fpos64_t","div_t":"div_t","ldiv_t":"ldiv_t","lldiv_t":"lldiv_t","locale_t":"struct __locale_struct *","__gnuc_va_list":"void *","timer_t":"void *","clockid_t":"int","imaxdiv_t":"imaxdiv_t","int8":"signed char","uint8":"unsigned char","int16":"short","uint16":"unsigned short","int32":"int","uint32":"unsigned int","int64":"long long","uint64":"unsigned long long","ushort":"unsigned short","uint":"unsigned int","ulong":"unsigned long","xint8":"signed char","coordxy":"short","xint16":"short","boolean":"signed char","seenV":"unsigned char","readLenType":"unsigned int","nhsym":"unsigned char","coord":"struct nhcoord","id_t":"unsigned int","idtype_t":"idtype_t","suseconds_t":"int","fd_mask":"unsigned long","fd_set":"fd_set","rlim_t":"unsigned long long","enum nhcolortype":"int","color_attr":"struct color_and_attr","nhl_sandbox_info":"struct nhl_sandbox_info","enum NHL_pcall_action":"int","NHL_pcall_action":"enum NHL_pcall_action","enum optchoice":"int","enum optset_restrictions":"int","enum option_phases":"int","enum OptType":"int","enum Y_N":"int","enum Off_On":"int","enum OptSection":"int","enum menu_terminology_preference":"int","enum opt":"int","aligntyp":"signed char","align":"struct align","enum uchangealign_reasons":"int","enum weight_constants":"int","d_level":"struct d_level","d_flags":"struct d_flags","s_level":"struct s_level","enum level_region_types":"int","dest_area":"struct dest_area","exclusion_zone":"struct exclusion_zone","dungeon":"struct dungeon","branch":"struct branch","mapseen":"struct mapseen","stairway":"struct stairway","enum obj_material_types":"int","enum obj_armor_types":"int","enum objclass_defchars":"int","enum objclass_classes":"int","enum objclass_syms":"int","enum objects_nums":"int","enum misc_object_nums":"int","winid":"int","anything":"union any","enum any_types":"int","menu_item":"struct mi","glyph_map":"struct glyph_map_entry","glyph_info":"struct glyphinfo","enum perm_invent_toggles":"int","enum inv_mode_bits":"int","enum inv_modes":"int","enum to_core_flags":"int","enum from_core_requests":"int","win_request_info":"struct win_request_info_t","enum win_display_modes":"int","enum getloc_filters":"int","enum windowcolors_windows":"int","enum debug_fuzzer_states":"int","enum plnmsg_types":"int","enum runmode_types":"int","enum gloctypes":"int","NhRect":"struct nhrect","enum mon_defchars":"int","enum mon_syms":"int","enum cmap_symbols":"int","enum symset_handling_types":"int","enum symparse_range":"int","enum misc_symbols":"int","enum graphics_sets":"int","enum do_customizations":"int","enum customization_types":"int","enum trap_types":"int","enum trap_result":"int","enum trap_immunities":"int","enum prop_types":"int","enum monnums":"int","enum ms_sounds":"int","enum mgender":"int","enum ls_sources":"int","enum zap_colors":"int","enum altar_colors":"int","enum explosion_types":"int","enum expl_types":"int","enum explode_colors":"int","enum altar_types":"int","enum level_walls":"int","enum glyphmap_change_triggers":"int","enum glyph_offsets":"int","enum docrt_flags_bits":"int","gbuf_entry":"gbuf_entry","enum statusfields":"int","enum relationships":"int","enum blconditions":"int","enum hlattribs":"int","enum nh_tips":"int","enum engraving_texts":"int","enum roomtype_types":"int","callback_proc":"boolean (*)(genericptr_t, genericptr_t)","NhRegion":"NhRegion","enum levl_typ_types":"int","dlevel_t":"dlevel_t","select_iter_func":"void (*)(coordxy, coordxy, void *)","enum soundlib_ids":"int","enum instruments":"int","enum sound_effect_entries":"int","enum ambience_actions":"int","enum ambiences":"int","enum voice_moreinfo":"int","enum achievements_arg2":"int","enum findsound_approaches":"int","enum sound_file_flags":"int","enum spellknowledge":"int","timeout_proc":"void (*)(union any *, long)","enum timer_type":"int","enum timeout_types":"int","timer_element":"struct fe","enum wp_ids":"int","enum attrib_types":"int","enum dogfood_types":"int","enum wpn_chk_flags":"int","enum m_ap_types":"int","enum m_seen_resistance":"int","enum p_skills":"int","enum skill_levels":"int","enum achivements":"int","enum utraptypes":"int","enum utotypes":"int","Str_or_Len":"union str_or_len","enum artifacts_nums":"int","enum misc_arti_nums":"int","enum bcargs":"int","enum bhit_call_types":"int","enum bodypart_types":"int","enum bubble_contains_types":"int","enum cmdq_cmdtypes":"int","cmdcount_nht":"long","enum nh_keyfunc":"int","enum cost_alteration_types":"int","enum unpaid_cost_flags":"int","enum digcheck_result":"int","enum dismount_types":"int","enum lua_theme_group":"int","enum earlyarg":"int","enum encumbrance_types":"int","enum game_end_types":"int","enum getobj_callback_returns":"int","enum getpos_retval":"int","enum hmon_atkmode_types":"int","enum hunger_state_types":"int","enum inventory_counts":"int","light_source":"struct ls_t","enum movemodes":"int","enum movementdirs":"int","enum nhcore_calls":"int","enum nhcb_calls":"int","enum polyself_flags":"int","enum restore_stages":"int","enum InputState":"int","Loot":"struct sortloot_item","strbuf_t":"struct strbuf","enum stoning_checks":"int","lev_region":"lev_region","enum vanq_order_modes":"int","enum saveformats":"int","NHFILE":"struct nh_file","mmflags_nht":"unsigned int","lua_State":"struct lua_State","lua_Number":"double","lua_Integer":"long long","lua_Unsigned":"unsigned long long","lua_KContext":"long","lua_CFunction":"int (*)(lua_State *)","lua_KFunction":"int (*)(lua_State *, int, lua_KContext)","lua_Reader":"const char *(*)(lua_State *, void *, size_t *)","lua_Writer":"int (*)(lua_State *, const void *, size_t, void *)","lua_Alloc":"void *(*)(void *, void *, size_t, size_t)","lua_WarnFunction":"void (*)(void *, const char *, int)","lua_Debug":"struct lua_Debug","lua_Hook":"void (*)(lua_State *, lua_Debug *)","luaL_Buffer":"struct luaL_Buffer","luaL_Reg":"struct luaL_Reg","luaL_Stream":"struct luaL_Stream","enum invoke_prop_types":"int","nomux_cell":"nomux_cell","tty_menu_item":"struct tty_mi","chtype":"unsigned int","mmask_t":"unsigned int","NCURSES_BOOL":"unsigned char","SCREEN":"struct screen","WINDOW":"struct _win_st","attr_t":"unsigned int","cchar_t":"cchar_t","NCURSES_OUTC":"int (*)(int)","NCURSES_WINDOW_CB":"int (*)(WINDOW *, void *)","NCURSES_SCREEN_CB":"int (*)(SCREEN *, void *)","NCURSES_OUTC_sp":"int (*)(SCREEN *, int)","MEVENT":"MEVENT","TERMTYPE":"struct termtype","TERMINAL":"struct term"},"sizeof":{"FILE *":"sizeof_1","anything":"sizeof_2","boolean":"sizeof_3","char":"sizeof_4","char *":"sizeof_5","char **":"sizeof_6","char[128]":"sizeof_7","char[256]":"sizeof_8","char[258]":"sizeof_9","char[260]":"sizeof_10","char[31]":"sizeof_11","char[32]":"sizeof_12","char[40]":"sizeof_13","const char *":"sizeof_14","const char[14]":"sizeof_15","const struct conditions_t":"sizeof_16","const struct conditions_t[30]":"sizeof_17","glyph_info":"sizeof_18","int":"sizeof_19","int[128]":"sizeof_20","int[3]":"sizeof_21","long":"sizeof_22","long *":"sizeof_23","menu_item":"sizeof_24","menu_item *":"sizeof_25","short":"sizeof_26","struct DisplayDesc":"sizeof_27","struct WinDesc":"sizeof_28","struct WinDesc *":"sizeof_29","struct classic_representation":"sizeof_30","struct color_and_attr":"sizeof_31","struct conditions_t":"sizeof_32","struct const_globals":"sizeof_33","struct display_hints":"sizeof_34","struct flag":"sizeof_35","struct from_core":"sizeof_36","struct glyph_map_entry":"sizeof_37","struct glyphinfo":"sizeof_38","struct instance_flags":"sizeof_39","struct instance_globals_c":"sizeof_40","struct instance_globals_g":"sizeof_41","struct instance_globals_m":"sizeof_42","struct instance_globals_s":"sizeof_43","struct instance_globals_saved_p":"sizeof_44","struct instance_globals_t":"sizeof_45","struct mi":"sizeof_46","struct sinfo":"sizeof_47","struct symsetentry":"sizeof_48","struct tc_gbl_data":"sizeof_49","struct tc_lcl_data":"sizeof_50","struct tty_mi":"sizeof_51","struct tty_status_fields":"sizeof_52","struct unicode_representation":"sizeof_53","struct win_request_info_t":"sizeof_54","struct window_procs":"sizeof_55","struct you":"sizeof_56","tty_menu_item":"sizeof_57","tty_menu_item *":"sizeof_58","uint32":"sizeof_59","uint8":"sizeof_60","union any":"sizeof_61","unsigned int":"sizeof_62","unsigned long":"sizeof_63","win_request_info":"sizeof_64","winid":"sizeof_65"},"fieldAliases":{"struct instance_flags":{"eight_bit_tty":"wc_eight_bit_input","use_color":"wc_color","hilite_pet":"wc_hilite_pet","use_inverse":"wc_inverse"}}};
const nativeReturns = {"addtopl":"void","alloc":"long *","backsp":"void","bot":"void","cl_end":"void","cl_eos":"void","clearlocks":"void","cmov":"void","copyright_banner_line":"const char *","critically_low_hp":"boolean","debugcore":"boolean","decode_mixed":"char *","docrt":"void","docrt_flags":"void","dupstr":"char *","eos":"char *","flush_screen":"void","free_pickinv_cache":"void","genl_player_setup":"int","genl_preference_update":"void","genl_status_enablefield":"void","genl_status_finish":"void","genl_status_init":"void","gettty":"void","getwindowsz":"void","graph_off":"void","graph_on":"void","home":"void","impossible":"void","map_menu_cmd":"char","menuitem_invert_test":"boolean","mixed_to_utf8":"char *","more":"void","nh_terminate":"void","nhassert_failed":"void","nocmov":"void","nomux_capture_write_input_boundary":"void","nomux_putch":"void","nomux_raw_emit":"void","panic":"void","paniclog":"void","pline":"void","pmatchi":"boolean","randomkey":"char","redraw_map":"void","remember_topl":"void","repad_with_dashes":"void","restore_menu":"int","row_refresh":"void","set_wc2_option_mod_status":"void","setftty":"void","settty":"void","show_topl":"void","standoutbeg":"void","standoutend":"void","stat_cap_indx":"int","status_initialize":"void","tabexpand":"char *","teleport_getch":"int","term_attr_fixup":"int","term_clear_screen":"void","term_curs_set":"void","term_end_attr":"void","term_end_color":"void","term_end_extracolor":"void","term_end_raw_bold":"void","term_shutdown":"void","term_start_attr":"void","term_start_bgcolor":"void","term_start_color":"void","term_start_extracolor":"void","term_start_raw_bold":"void","term_startup":"void","tty_doprev_message":"int","tty_getlin":"void","tty_nhbell":"void","update_topl":"void","xputs":"void","xwaitforspace":"void"};
const states = new WeakMap();
export function createWinttyEnvironment(services,L,state){
    const C=Object.assign(Object.create(services),L);
    const memo=fn=>{
        const values=new Map();
        return key=>{
            let value=values.get(key);
            if(value===undefined) values.set(key,value=fn(key));
            return value;
        };
    };
    const clean=memo(t=>t.replace(/\b(?:const|volatile)\b/g,'').replace(/\s+/g,' ').trim());
    const canonical=memo(t=>{t=clean(t);const seen=new Set();while(schema.aliases[t]&&!seen.has(t)){seen.add(t);const enumKey='enum_signed_'+t.replace(/\W+/g,'_').replace(/^_|_$/g,'');t=t.startsWith('enum ')&&L[enumKey]!==undefined?(Number(L[enumKey])?'int':'unsigned int'):clean(schema.aliases[t]);}return t;});
    const key=memo(t=>canonical(t).replace(/\W+/g,'_').replace(/^_|_$/g,''));
    const native=services.nativeOwner?.nativeArena?services.nativeOwner:undefined,nativeRecords=native?.nativeRecords;
    const fixed=services.nativeFixedProvider===true,aliased=new WeakSet();
    const nativeTypes=new Map(Object.keys(schema.records).map(type=>[canonical(type).replace(/^(struct |union )/,''),canonical(type)]));
    const recordType=o=>nativeRecords?nativeTypes.get(nativeRecords.kindOf(o))??o.nativeType:o.nativeType;
    let dataView;
    const dv=()=>{if(native?.nativeArena)return native.nativeArena.memory.view;const buffer=services.heap().buffer;if(dataView?.buffer!==buffer)dataView=new DataView(buffer);return dataView;};
    const raw=v=>CAdapter.unsignedPointer(v);
    const address=v=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0?(v===0?0:v):Number(raw(typeof v==='string'?services.literal(v):v));
    const isTable=v=>!!v&&typeof v==='object'&&!!v.table;
    const primitive={char:[1,true],'signed char':[1,true],'unsigned char':[1,false],short:[2,true],'unsigned short':[2,false],int:[4,true],'unsigned int':[4,false],long:[8,true],'unsigned long':[8,false],'long long':[8,true],'unsigned long long':[8,false]};
    const arrayType=memo(t=>t.includes('(*)')?null:clean(t).match(/^(.*?)\[([^\]]*)\](.*)$/));
    const size=memo(t=>{
        t=canonical(t);if(t.includes('*')&&t.includes('('))return 8;const a=arrayType(t);
        if(a)return size(a[1]+a[3])*Number(a[2]);
        if(t.includes('*'))return 8;
        if(primitive[t])return primitive[t][0];
        const n=L[schema.sizeof[t]??key(t)+'_size'];
        if(n===undefined)throw Error('WINTTY unreviewed native sizeof '+t);
        return Number(n);
    });
    function scalar(p,t,value,writing){
        t=canonical(t);const [n,s]=primitive[t]??[];
        if(!n)throw Error('WINTTY unreviewed scalar '+t);
        const method=(n===8?'Big':'')+(s?'Int':'Uint')+n*8;
        if(!writing)return dv()['get'+method](address(p),true);
        value=n===8?BigInt(value):typeof value==='bigint'?Number(s?BigInt.asIntN(n*8,value):BigInt.asUintN(n*8,value)):Number(value);dv()['set'+method](address(p),value,true);return scalar(p,t);
    }
    function ptr(p,t){
        if(isNativeValueReference(p)){if(canonical(t)!==p.type)throw Error('Native WINTTY record type mismatch');return p.object();}
        if(isTable(p))return p;
        const a=arrayType(t);t=canonical(t);
        if(!raw(p))return 0;
        if(a)return address(p);
        return schema.records[t]?record(p,t):raw(p)>9007199254740991n?raw(p):address(p);
    }
    function read(p,t){
        if(t==='char'||t==='const char')return dv().getInt8(address(p));
        if(t==='short')return dv().getInt16(address(p),true);
        if(native && t==='char *')return native.nativeArena.pointer(address(p));
        t=canonical(t);const a=arrayType(t);
        if(a)return address(p);
        if(t.includes('('))return dv().getBigUint64(address(p),true);
        if(t.endsWith('*')){const v=dv().getBigUint64(address(p),true);return ptr(v,t.slice(0,-1));}
        if(schema.records[t])return record(p,t);
        return scalar(p,t);
    }
    function write(p,t,value){
        if(t==='char'&&typeof value==='number'){
            dv().setInt8(address(p),value);
            return value<<24>>24;
        }
        if(t==='short'&&typeof value==='number'){
            dv().setInt16(address(p),value,true);
            return value<<16>>16;
        }
        t=canonical(t);
        if(t.includes('(')){dv().setBigUint64(address(p),raw(value),true);return raw(value);}
        if(t.endsWith('*')){dv().setBigUint64(address(p),raw(typeof value==='string'?services.literal(value):value),true);return ptr(value,t.slice(0,-1));}
        if(schema.records[t]||arrayType(t)){const bytes=services.heap().slice(address(value),address(value)+size(t));services.heap().set(bytes,address(p));return read(p,t);}
        return scalar(p,t,value,true);
    }
    function record(p,t){
        if(nativeRecords)return nativeRecord(p,canonical(t));
        if(!raw(p))return 0;t=canonical(t);const at=raw(p),fields=schema.records[t];
        if(!fields)throw Error('WINTTY unreviewed native record '+t);
        return new Proxy({address:at>9007199254740991n?at:Number(at),nativeType:t},{
            get(o,f){if(f in o)return o[f];f=schema.fieldAliases[t]?.[f]??f;const d=fields[f];if(!d)return undefined;
                if(d.bit)return services.getBit(o.address,bitIndices[t+'.'+f]);
                return read(address(o.address)+Number(L['offset_'+key(t)+'_'+f]),d.type);},
            set(o,f,v){f=schema.fieldAliases[t]?.[f]??f;const d=fields[f];if(!d)return false;
                if(d.bit)services.setBit(o.address,bitIndices[t+'.'+f],Number(v));
                else write(address(o.address)+Number(L['offset_'+key(t)+'_'+f]),d.type,v);return true;}
        });
    }
    function nativeRecord(p,type){
            const result=nativeRecords.record(type,p),aliases=schema.fieldAliases[type];
            if(result&&aliases&&(!fixed||!aliased.has(result))){
                CAdapter.installStringAliases(result,aliases,true);
                if(fixed)aliased.add(result);
            }
            return result;
    }
    const bitIndices={};
    function tablePointer(table,index=0,type='char *'){
        return new Proxy({table,index,type},{get(o,k){if(k in o)return o[k];return o.table[o.index]?.[k];},set(o,k,v){o.table[o.index][k]=v;return true;}});
    }
    // Independent compiler layout validation precedes cache publication. None
    // of these checks allocates a source automatic or retains a heap view.
    for(const [t,fields]of Object.entries(schema.records)){
        if(!Number.isInteger(Number(L[key(t)+'_size']))||Number(L[key(t)+'_size'])<=0)throw Error('WINTTY record layout '+t);
        for(const [f,d]of Object.entries(fields)){
            if(d.bit)continue;
            const field=key(t)+'_'+f,actual=Number(L['width_'+field]);
            if(actual!==size(d.type))throw Error('WINTTY field width '+t+'.'+f+' native='+actual+' expected='+size(d.type)+' type='+d.type+' key='+field);
            const p=primitive[canonical(d.type)];
            if(p&&Number(L['signed_'+field])!==Number(p[1]))throw Error('WINTTY field signedness '+t+'.'+f);
        }
    }
    C.ptrAdd=(p,count,t)=>{
        if (Number.isSafeInteger(p) && p >= 0 && Number.isSafeInteger(count)) {
            const offset = count * size(t), at = p + offset;
            if (Number.isSafeInteger(offset) && Number.isSafeInteger(at) && at >= 0) {
                if (!at) return 0;
                const type = canonical(t);
                return schema.records[type] ? record(at,type) : at;
            }
        }
        count=BigInt(count);if(isTable(p))return tablePointer(p.table,p.index+Number(count),p.type);
        const at=BigInt.asUintN(64,raw(p)+count*BigInt(size(t)));
        return ptr(at,t);
    };
    C.ptrDiff=(a,b,t)=>isTable(a)&&isTable(b)?BigInt((a.index-b.index)*size(a.type))/BigInt(size(t)):BigInt.asIntN(64,raw(a)-raw(b))/BigInt(size(t));
    C.ptrCompare=(a,b,op)=>{
        let x,y;if(isTable(a)||isTable(b)){if(!isTable(a)||!isTable(b)){x=isTable(a)?1n:raw(a);y=isTable(b)?1n:raw(b);}else{if(a.table!==b.table)throw Error('WINTTY unrelated private table comparison');x=a.index;y=b.index;}}
        else{x=raw(a);y=raw(b);}
        switch(op){case'==':return Number(x===y);case'!=':return Number(x!==y);case'<':return Number(x<y);case'>':return Number(x>y);case'<=':return Number(x<=y);case'>=':return Number(x>=y);default:throw Error('WINTTY pointer comparison');}
    };
    C.deref=(p,t)=>t.includes('(')&&!t.includes('(*')?raw(p):isTable(p)?p.table[p.index]:read(p,t);
    C.store=(p,t,v)=>{if(isTable(p)){p.table[p.index]=v;return v;}return write(p,t,v);};
    C.reference=(p,t)=>({address:address(p),get value(){return C.deref(p,t);},set value(v){C.store(p,t,v);}});
    C.fieldRef=(o,f)=>{
        f=schema.fieldAliases[recordType(o)]?.[f]??f;
        const d=schema.records[recordType(o)]?.[f];
        if(d&&!d.bit){const p=address(o)+Number(L['offset_'+key(recordType(o))+'_'+f]);return schema.records[canonical(d.type)]?record(p,d.type):arrayType(d.type)?p:C.reference(p,d.type);}
        return {get value(){return o[f];},set value(v){o[f]=v;}};
    };
    C.bump=(ref,delta,post,t)=>{const old=ref.value;ref.value=t.includes('*')?C.ptrAdd(old,delta,t.slice(0,t.lastIndexOf('*'))):typeof old==='bigint'?old+BigInt(delta):old+delta;return post?old:ref.value;};
    C.truth=v=>isTable(v)?true:typeof v==='object'&&v!==null?'address'in v?raw(v)!==0n:true:!!v;
    C.castPointer=(p,t)=>{
        if(isTable(p))return p;
        if(typeof p==='string')p=services.literal(p);
        if(t.includes('('))return raw(p);
        return t.includes('*')?ptr(p,t.slice(0,t.lastIndexOf('*'))):p;
    };
    C.argument=(v,t)=>{
        if(native && Number.isFinite(v)){
            if(t==='winid' || t==='int')return v|0;
            if(t==='coordxy')return v<<16>>16;
        }
        return t.includes('*')||arrayType(t)?C.castPointer(v,t):C.castScalar(v,t);
    };
    C.castScalar=(v,t)=>{t=canonical(t);const [n,s]=primitive[t]??[];if(!n)return v;if(native&&n!==8&&typeof v==='number'&&Number.isFinite(v)){const bits=n*8;return s?v<<(32-bits)>>(32-bits):n===4?v>>>0:v&((1<<bits)-1);}const b=typeof v==='bigint'?v:BigInt(Math.trunc(Number(v)));return n===8?(s?BigInt.asIntN(64,BigInt(v)):BigInt.asUintN(64,BigInt(v))):Number(s?BigInt.asIntN(n*8,b):BigInt.asUintN(n*8,b));};
    for(const [name,t]of Object.entries({char:'signed char',uchar:'unsigned char',short:'short',ushort:'unsigned short',int:'int',uint:'unsigned int',long:'long',ulong:'unsigned long'}))C[name]=v=>C.castScalar(v,t);
    for(const [k,v]of Object.entries(L))if(Number(L['constwidth_'+k])===8)C[k]=L['constsigned_'+k]?BigInt.asIntN(64,BigInt(v)):BigInt.asUintN(64,BigInt(v));
    C.float=Math.fround;C.double=Number;
    C.sizeof=size;
    C.literal=s=>services.literal(s);
    C.localArray=(t,initializer)=>{
        const p=services.stackAlloc(size(t));
        if(initializer){services.heap().fill(0,address(p),address(p)+size(t));const a=arrayType(t),element=a[1]+a[3];
            if(typeof initializer==='number'||typeof initializer==='bigint'){let n=0;while(n<size(t)&&services.heap()[address(initializer)+n])n++;services.heap().set(services.heap().slice(address(initializer),address(initializer)+Math.min(size(t),n+1)),address(p));}
            else for(let i=0;i<initializer.length;i++)write(address(p)+i*size(element),element,initializer[i]);}
        return address(p);
    };
    C.localRecordArray=t=>tablePointer(Array.from({length:Number(arrayType(t)[2])},()=>({})),0,arrayType(t)[1]+arrayType(t)[3]);
    C.recordLocal=(t,initializer)=>{const p=services.stackAlloc(size(t));if(initializer)write(p,t,initializer);return record(p,t);};
    C.scalarLocal=(t,initializer)=>{const kind={char:'Int8','signed char':'Int8',short:'Int16',int:'Int32'}[canonical(t)];if(native&&kind)return createNativeScalarLocal(initializer,kind,services.stackAlloc,dv,{uninitialized:initializer===undefined,requireLifetime:true});const p=services.stackAlloc(size(t));if(initializer!==undefined)write(p,t,initializer);return C.reference(p,t);};
    C.declareStatic=(name,t,initial)=>{
        if(state.statics.has(name))return;
        if(arrayType(t)){
            if(canonical(t).startsWith('char[')){const p=services.staticStorage(name);services.heap().fill(0,p,p+size(t));if(initial)services.heap().set(services.heap().slice(address(initial),address(initial)+size(t)),p);state.statics.set(name,{value:p});}
            else state.statics.set(name,{value:tablePointer(initial,0,arrayType(t)[1]+arrayType(t)[3])});
        }else{let value=C.castScalar(initial,t);state.statics.set(name,{get value(){return value;},set value(v){value=C.castScalar(v,t);}});}
    };
    C.staticCell=name=>{const cell=state.statics.get(name);if(!cell)throw Error('WINTTY uninitialized source static '+name);return cell;};
    C.winttyState=state;
    C.callLocal=(fn,...args)=>{return CAdapter.callWithStack(services,fn,...args);};
    C.callback=(name,fn)=>{const token=services.callbackPointer(name);if(!token)throw Error('WINTTY missing native callback identity '+name);return token;};
    C.callIndirect=(token,type,...args)=>services.callIndirect(token,type,...args);
    function globalReader(at,t){
        const type=canonical(t);
        if(arrayType(type))return at;
        if(type.includes('('))return ()=>dv().getBigUint64(at(),true);
        if(type.endsWith('*')){
            const target=canonical(type.slice(0,-1));
            const pointer=index=>native.nativeArena.pointer(at(index));
            if (!schema.records[target]) return pointer;
            let last;
            return index => {
                const address = pointer(index);
                if (last?.address !== address) last = nativeRecord(address,target);
                return last;
            };
        }
        if(schema.records[type]){
            let value;
            return ()=>value??=nativeRecord(at(),type);
        }
        const [bytes,signed]=primitive[type]??[];
        if(!bytes)throw Error('WINTTY unreviewed global type '+type);
        const method='get'+(bytes===8?'Big':'')+(signed?'Int':'Uint')+bytes*8;
        return ()=>dv()[method](at(),true);
    }
    const fixedGlobals=new Map();
    for(const [index,[name,t]]of Object.entries(schema.globals).entries()){
        const at=fixed?services.bindGlobal(index):()=>services.global(index);
        if(fixed)fixedGlobals.set(name,at);
        Object.defineProperty(C,name,{get:fixed?globalReader(at,t):()=>read(at(),t),set:v=>write(at(),t,v)});
    }
    if(fixed){
        const wins=fixedGlobals.get('wins')(),glyphGraphics=fixedGlobals.get('gc')()+L.offset_struct_instance_globals_c_currentgraphics;
        const symbols=fixedGlobals.get('gs')()+L.offset_struct_instance_globals_s_symset;
        C.windowAt=globalReader(window=>wins+window*8,'struct WinDesc *');
        C.currentGraphicsHandling=()=>{
            const graphics=dv().getInt32(glyphGraphics,true);
            return dv().getUint32(symbols+graphics*L.struct_symsetentry_size+L.offset_struct_symsetentry_handling,true);
        };
    }else{
        C.windowAt=window=>C.deref(C.ptrAdd(C.wins,window,'struct WinDesc *'),'struct WinDesc *');
        C.currentGraphicsHandling=()=>C.uint(C.deref(C.ptrAdd(C.gs.symset,C.gc.currentgraphics,'struct symsetentry'),'struct symsetentry').handling);
    }
    if(fixed){
        const gm=L.offset_struct_glyphinfo_gm;
        const sym=gm+L.offset_struct_glyph_map_entry_sym;
        const scalar=(offset,method,fromObject)=>value=>typeof value==='number'&&value
            ? dv()[method](value+offset,true) : fromObject(value);
        C.glyphInput=value=>isNativeValueReference(value)?value.object():address(value);
        C.glyphChar=scalar(L.offset_struct_glyphinfo_ttychar,'getInt32',value=>value.ttychar);
        C.glyphColor=scalar(sym+L.offset_struct_classic_representation_color,'getInt32',value=>value.gm.sym.color);
        C.glyphFlags=scalar(gm+L.offset_struct_glyph_map_entry_glyphflags,'getUint32',value=>value.gm.glyphflags);
        C.glyphCustomColor=scalar(gm+L.offset_struct_glyph_map_entry_customcolor,'getUint32',value=>value.gm.customcolor);
        C.glyphColorIndex=scalar(gm+L.offset_struct_glyph_map_entry_color256idx,'getUint16',value=>value.gm.color256idx);
        C.glyphFrameColor=scalar(L.offset_struct_glyphinfo_framecolor,'getUint32',value=>value.framecolor);
        C.glyphUtf8=value=>{
            if(typeof value!=='number')return value.gm.u?.utf8str;
            const unicode=native.nativeArena.pointer(value+gm+L.offset_struct_glyph_map_entry_u);
            return unicode&&native.nativeArena.pointer(unicode+L.offset_struct_unicode_representation_utf8str);
        };
    }else{
        C.glyphInput=value=>C.argument(value,'const glyph_info *');
        C.glyphChar=value=>value.ttychar;
        C.glyphColor=value=>value.gm.sym.color;
        C.glyphFlags=value=>value.gm.glyphflags;
        C.glyphCustomColor=value=>value.gm.customcolor;
        C.glyphColorIndex=value=>value.gm.color256idx;
        C.glyphFrameColor=value=>value.framecolor;
        C.glyphUtf8=value=>value.gm.u?.utf8str;
    }
    for(const [name,t]of Object.entries(nativeReturns)){
        if(t.includes('*'))C[name]=(...a)=>C.castPointer(services[name](...a),t);
    }
    const dataTypes={"tty_procs": "struct window_procs", "winpanicstr": "const char[22]", "defmorestr": "char[9]", "clipping": "boolean", "clipx": "int", "clipxmax": "int", "clipy": "int", "clipymax": "int", "GFlag": "boolean", "calling_from_update_inventory": "boolean", "default_menu_cmds": "const char[12]", "resize_mesg": "volatile int", "tty_menu_promptstyle": "color_attr", "encvals": "const char *const[3][6]", "twolineorder": "const enum statusfields[3][19]", "threelineorder": "const enum statusfields[3][19]", "windowdata_init": "boolean", "cond_shrinklvl": "int", "enclev": "int", "enc_shrinklvl": "int", "dlvl_shrinklvl": "int", "truncation_expected": "boolean", "do_field_opt": "int"};
    function dataScalar(v){
        if(v&&typeof v==='object'&&v.operator){const values=v.values.map(dataScalar);switch(v.operator){case'|':return BigInt(values[0])|BigInt(values[1]);case'&':return BigInt(values[0])&BigInt(values[1]);case'-':return values.length===1?-BigInt(values[0]):BigInt(values[0])-BigInt(values[1]);default:throw Error('WINTTY original initializer operator '+v.operator);}}
        if(typeof v==='string'){if(L[v]===undefined)throw Error('WINTTY original initializer constant '+v);return L[v];}return v;
    }
    function pack(at,t,value){
        t=canonical(t);const a=arrayType(t);
        if(a){const element=a[1]+a[3],count=Number(a[2]);if(typeof value==='string'&&canonical(element)==='char'){for(let i=0;i<count;i++)scalar(at+i,'char',i<value.length?value.charCodeAt(i):0,true);return;}
            for(let i=0;i<count;i++)pack(at+i*size(element),element,value?.[i]??0);return;}
        if(t.includes('(')){write(at,t,value?services.callbackPointer(value):0);return;}
        if(t.endsWith('*')){write(at,t,typeof value==='string'?services.literal(value):value);return;}
        if(schema.records[t]){for(const[f,d]of Object.entries(schema.records[t])){if(d.bit){services.setBit(at,bitIndices[t+'.'+f],Number(dataScalar(value?.[f]??0)));continue;}pack(at+Number(L['offset_'+key(t)+'_'+f]),d.type,value?.[f]??0);}return;}
        scalar(at,t,dataScalar(value),true);
    }
    if(!state.initialized){
        for(const[name,t]of Object.entries(dataTypes)){const index=Object.keys(schema.globals).indexOf(name);if(index<0)throw Error('WINTTY missing native catalogue '+name);pack(services.global(index),t,core[name+'_initial']);}
        state.initialized=true;
    }
    if(native){installNativeIntegerCasts(C);C.nativeState=native;C.nativeNamespace=createNativeWintty(C);}
    return C;
}
export function initializeWintty(services,L){return callWintty(services,L,null);}
function stateFor(services){let state=states.get(services.moduleKey);if(!state){state={statics:new Map(),tables:new Map(),environments:new WeakMap()};states.set(services.moduleKey,state);}return state;}
export function winttyState(services){return stateFor(services);}
export function callWintty(services,L,name,...args){
    const state=stateFor(services);let entry=state.environments.get(L);
    if(services.nativeFixedProvider===true){
        if(!entry){
            entry={environment:createWinttyEnvironment(services,L,state),services};
            state.environments.set(L,entry);
        }
        if(entry.services!==services)throw new Error('Fixed WINTTY service owner changed');
        if(name===null)return;
        const C=entry.environment,saved=services.stackSave();
        const filePager = name === 'tty_display_file';
        const owner = services.moduleKey;
        if (filePager) owner.filePagerDepth = (owner.filePagerDepth ?? 0) + 1;
        C.nativeState.enter();
        try { return C.nativeNamespace[name](...args); }
        finally {
            if (filePager) owner.filePagerDepth--;
            C.nativeState.leave();
            services.stackRestore(saved);
        }
    }
    if(!entry){
        const slot={current:services};
        // These are dependency accessors, not source callbacks. The active
        // service context can change at each entry and nested C-to-JS call.
        const forwarding=new Proxy(Object.create(null),{
            get:(_,k)=>Reflect.get(slot.current,k,slot.current),
            has:(_,k)=>Reflect.has(slot.current,k),
            ownKeys:()=>Reflect.ownKeys(slot.current),
            getOwnPropertyDescriptor:(_,k)=>{const d=Reflect.getOwnPropertyDescriptor(slot.current,k);return d?{...d,configurable:true}:undefined;}
        });
        try{
            const environment=createWinttyEnvironment(forwarding,L,state);
            entry={environment,slot};
            state.environments.set(L,entry); // publish only after validation
        }finally{slot.current=undefined;}
    }
    const previous=entry.slot.current;entry.slot.current=services;
    try{
        const saved=services.stackSave();
        try{if(name===null)return undefined;const C=entry.environment;if(!Object.hasOwn(C,'nativeNamespace'))return withCEnvironment(C,()=>core[name](...args));C.nativeState.enter();try{return C.nativeNamespace[name](...args);}finally{C.nativeState.leave();}}
        finally{services.stackRestore(saved);}
    }finally{entry.slot.current=previous;}
}

