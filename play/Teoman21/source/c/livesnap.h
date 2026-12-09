/* livesnap.h — what c/livesnap.c and c/livesnap-import.c share. */

#ifndef LIVESNAP_H
#define LIVESNAP_H

/* A level the hero has left, as a record shows it: its LevelDocument and
   the batches of its own that the global part lists after the live ones
   (FIELDS.md 10.2, 10.3), each as JSON text.  They are written when the
   level's file is (goto_level(), or a restore splitting a save file), and
   every export repeats them until the hero comes back. */
struct stored_level {
    int ledger;
    char *doc;          /* its LevelDocument */
    char *room_order;   /* its roomOrder array */
    char *timers;       /* its timers' entries:  "timer:N": {...}, ... */
    char *timer_ids;    /* their queue order:    "timer:N", ... */
    char *light_refs;   /* its light sources, in light order: refs */
    char *bills;        /* its shop-bill objects' entries */
    char *bill_ids;     /* their order */
};
extern struct stored_level stored[MAXLINFO];

/* The DEC line-drawing characters as the screen shows them (js/terminal.js
   DEC_TO_UNICODE); the set's other characters show as themselves.  A record
   writes the message window as it is seen, so a symbol drawn from the set
   (a farlook answer's first character) is its Unicode character there. */
struct dec_symbol {
    char dec;        /* the character drawn in the line-drawing set */
    unsigned shown;  /* the Unicode character the screen shows */
};
extern const struct dec_symbol dec_symbols[];

/* The Lua functions the game calls at its callback points (nh.callback),
   as a record names them (FIELDS.md 11.5).  In 5.0.0 only the tutorial
   registers any, one at each point it uses (nhlib.lua tutorial_enter()). */
struct script_callback {
    const char *field;          /* ScriptState.data.callbacks member */
    int point;                  /* NHCB_* */
    const char *handler;        /* the record's name for the function */
    const char *lua_function;   /* nhlib.lua's */
};
#define NUM_SCRIPT_CALLBACKS 4
extern const struct script_callback script_callbacks[NUM_SCRIPT_CALLBACKS];

/* nhlua.c: the tutorial's script state */
extern boolean livesnap_tutorial_transition_available(void);
extern void livesnap_set_tutorial_transition_available(boolean);
extern boolean livesnap_hunger_warning_done(void);
extern void livesnap_use_up_hunger_warning(void);
extern void livesnap_add_callback(int, const char *);

#endif /* LIVESNAP_H */
