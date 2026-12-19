/* ---- 7: objects --------------------------------------------------------- */

static void put_monster_record(struct monst *, boolean nested);

/* A dungeon's name.  A module's replacement branch keeps the internal name
   "Sokoban" (its dname shows the module's displayName, ext.c). */
static const char *
dungeon_name(int dnum)
{
    return (dnum == sokoban_dnum && ext_branch_active())
               ? "Sokoban" : svd.dungeons[dnum].dname;
}

static void
put_level_address(d_level *lev)
{
    begin_map();
    key("levelId"), value_level(lev);
    field_str("dungeon", dungeon_name(lev->dnum));
    field_int("depth", depth(lev));
    field_int("ledger", ledger_no(lev));
    end_map();
}

/* the shopkeeper whose bill lists a used-up object (onbill() would call
   it a paid object on the bill) */
static struct monst *
billing_shopkeeper(struct obj *o)
{
    struct monst *shk;
    int i;

    for (shk = fmon; shk; shk = shk->nmon)
        if (shk->isshk && !DEADMONSTER(shk))
            for (i = 0; i < ESHK(shk)->billct; i++)
                if (ESHK(shk)->bill_p[i].bo_id == o->o_id)
                    return shk;
    return (struct monst *) 0;
}

static void
put_object_placement(struct obj *o)
{
    key("placement");
    begin_map();
    switch (o->where) {
    case OBJ_FLOOR:
        field_str("kind", "floor");
        field_str("level", level_part);
        break;
    case OBJ_BURIED:
        field_str("kind", "buried");
        field_str("level", level_part);
        break;
    case OBJ_CONTAINED:
        field_str("kind", "contained");
        key("container"), value_object_ref(o->ocontainer);
        break;
    case OBJ_INVENT:
        field_str("kind", "hero-inventory");
        break;
    case OBJ_MINVENT:
        field_str("kind", "monster-inventory");
        key("monster"), value_monster_ref(o->ocarry);
        break;
    case OBJ_ONBILL:
        field_str("kind", "shop-bill");
        key("shopkeeper"), value_monster_ref(billing_shopkeeper(o));
        break;
    case OBJ_MIGRATING: {
        d_level to, from;
        long mask = o->owornmask;
        static const long traits[] = { M2_UNDEAD, M2_WERE, M2_HUMAN, M2_ELF,
                                       M2_DWARF, M2_GNOME, M2_ORC, M2_DEMON,
                                       M2_GIANT };
        int i;

        field_str("kind", "migrating");
        to.dnum = o->ox, to.dlevel = o->oy;
        from.dnum = o->omigr_from_dnum, from.dlevel = o->omigr_from_dlevel;
        key("destination");
        if (to.dlevel > 0)
            put_level_address(&to);
        else
            value_null();
        key("migrationOrigin"), put_level_address(&from);
        field_str("arrival", table_entry(LSK_MIGR_ARRIVAL, LSK_MIGR_ARRIVAL_N,
                          (int) (mask & 0xff)));
        field_bool("doNotBreak", mask & MIGR_NOBREAK);
        field_bool("doNotScatter", mask & MIGR_NOSCATTER);
        field_bool("toSpecies", mask & MIGR_TO_SPECIES);
        field_bool("leftovers", mask & MIGR_LEFTOVERS);
        key("migrationTraits");
        begin_list();
        if (mask & MIGR_TO_SPECIES)
            for (i = 0; i < SIZE(traits); i++)
                if (o->corpsenm & traits[i])
                    value_str(valkey(LSK_MIGR_TRAIT, traits[i]));
        end_list();
        break;
    }
    case OBJ_DELETED:
        field_str("kind", "deleted");
        break;
    default:
        field_str("kind", "free");
    }
    end_map();
}

/* unmodeledState.spe when nothing goes there (0 can: a candy bar's) */
#define NO_SPE LONG_MIN

/* an spe outside the typed field's range: the field reads as the range
   minimum and the raw value goes to unmodeledState.spe */
static int
spe_within(int spe, int lo, int hi, long *unmodeled_spe)
{
    if (spe >= lo && spe <= hi)
        return spe;
    *unmodeled_spe = spe;
    return lo;
}

/* the type-selected fields (section 7.1's stateKind table).  A field at its
   schema default is left out, as the reference writes it: the judge fills
   defaults back in by the object's type, which it cannot do for a module's
   added type (its record shape comes from its "like" type), so there an
   explicit default would differ from the reference record. */
static void
put_object_state(struct obj *o, long *unmodeled_spe)
{
    int otyp = o->otyp, kind = (otyp < NUM_OBJECTS) ? LSK_OBJDEF[otyp].state
                                                    : LSK_OBJDEF[ext_like_otyp(otyp)].state;
    int spe = o->spe;

    switch (kind) {
    case LSK_SK_ENCHANTMENT:
        if (spe)
            field_int("enchantment", spe);
        break;
    case LSK_SK_CHARGES:
        if (spe)
            field_int("charges", spe);
        break;
    case LSK_SK_CORPSE:
    case LSK_SK_FIGURINE:
    case LSK_SK_STATUE: {
        int g = spe & (CORPSTAT_GENDER);

        field_str("species", monster_key(o->corpsenm));
        if (g == CORPSTAT_MALE || g == CORPSTAT_FEMALE || g == CORPSTAT_NEUTER)
            field_str("gender", g == CORPSTAT_MALE ? "male"
                                : g == CORPSTAT_FEMALE ? "female" : "neuter");
        if (kind == LSK_SK_STATUE && (spe & CORPSTAT_HISTORIC))
            field_bool("historic", TRUE);
        break;
    }
    case LSK_SK_EGG:
        if (o->corpsenm != NON_PM)
            field_str("species", monster_key(o->corpsenm));
        spe = spe_within(spe, 0, 2, unmodeled_spe);
        if (spe == 1)
            field_bool("laidByHero", TRUE);
        if (spe == 2)
            field_bool("royalJellyUpgraded", TRUE);
        break;
    case LSK_SK_TIN:
        if (spe == 1) {
            field_str("tinContents", "spinach");
        } else if (o->corpsenm == NON_PM) {
            field_str("tinContents", "empty");
            if (spe)
                *unmodeled_spe = spe;
        } else {
            field_str("tinContents", "monster");
            if (spe < 0 && -spe - 1 < LSK_TIN_PREP_N)
                field_str("preparation", LSK_TIN_PREP[-spe - 1]);
            else if (spe != 0)
                *unmodeled_spe = spe;
        }
        if (o->corpsenm != NON_PM)
            field_str("species", monster_key(o->corpsenm));
        break;
    case LSK_SK_FRUIT:
        key("fruit"), value_id("fruit", spe);
        break;
    case LSK_SK_CANDY_WRAPPER:
        field_str("wrapper", LSK_CANDY[spe_within(spe, 1, LSK_CANDY_N - 1,
                                           unmodeled_spe)]);
        break;
    case LSK_SK_TOWEL:
        if ((spe = spe_within(spe, 0, 7, unmodeled_spe)) != 0)
            field_int("wetness", spe);
        break;
    case LSK_SK_CANDELABRUM:
        if ((spe = spe_within(spe, 0, 7, unmodeled_spe)) != 0)
            field_int("attachedCandles", spe);
        break;
    case LSK_SK_MAGIC_LAMP:
        if (spe_within(spe, 0, 1, unmodeled_spe))
            field_bool("djinniPresent", TRUE);
        break;
    case LSK_SK_SPECIAL_CONTAINER:
        spe = spe_within(spe, 0, 2, unmodeled_spe);
        if (spe)
            field_str("specialContents",
                      spe == 1 ? "Schrodinger's cat" : "royal coffers");
        break;
    case LSK_SK_LEASH:
        if (o->leashmon) {
            key("leashedMonster");
            value_ref_in(level_part, "monsters", "monster", o->leashmon);
        }
        break;
    case LSK_SK_POTION_ORIGIN:
        if (o->corpsenm == 1)
            field_bool("fromSink", TRUE);
        break;
    case LSK_SK_SPELLBOOK_STUDY:
    case LSK_SK_NOVEL:
        if (kind == LSK_SK_NOVEL && o->novelidx)
            field_int("novelIndex", o->novelidx);
        if (o->spestudied)
            field_int("studyCount", o->spestudied);
        if (spe)
            *unmodeled_spe = spe;
        break;
    case LSK_SK_SCARE_MONSTER_SCROLL:
        if (spe_within(spe, 0, 1, unmodeled_spe))
            field_str("pickupState", "picked up");
        break;
    case LSK_SK_MAIL_SCROLL:
        spe = spe_within(spe, 0, 2, unmodeled_spe);
        if (spe)
            field_str("provenance", spe == 1 ? "bones or wish" : "written");
        break;
    case LSK_SK_VENOM:
        if (spe_within(spe, 0, 1, unmodeled_spe))
            field_bool("createdByHero", TRUE);
        break;
    case LSK_SK_LIGHT_ORIGIN:
        if (spe_within(spe, 0, 1, unmodeled_spe) == 0)
            field_bool("transformedFromSpecialLight", TRUE);
        break;
    case LSK_SK_STACK_VARIANT:
        if ((spe = spe_within(spe, 0, 7, unmodeled_spe)) != 0)
            field_int("stackVariant", spe);
        break;
    default:
        if (spe)
            *unmodeled_spe = spe;
        break;
    }
}

static void
put_object_record(struct obj *o)
{
    struct objdef_cond { unsigned char hazard, broken, recharge; } c;
    int like = o->otyp < NUM_OBJECTS ? o->otyp : ext_like_otyp(o->otyp);
    long unmodeled_spe = NO_SPE;
    char letter[2];
    struct obj *in;
    static const char *const losses[] = { "none", "other", "dropped",
                                          "stolen", "destroyed" };

    c.hazard = LSK_OBJDEF[like].hazard;
    c.broken = LSK_OBJDEF[like].broken;
    c.recharge = LSK_OBJDEF[like].recharge;
    begin_map();
    key("id"), value_id("object", o->o_id);
    field_str("type", object_key(o->otyp));
    put_object_placement(o);
    if (o->where == OBJ_FLOOR || o->where == OBJ_BURIED)
        field_coord("position", o->ox, o->oy);
    else
        field_null("position");
    field_int64("quantity", o->quan);
    field_int("weight", o->owt);
    letter[0] = o->invlet, letter[1] = 0;
    field_str("inventoryLetter", letter);
    key("artifact");
    if (o->oartifact)
        value_str(ls_artifact_key(o->oartifact));
    else
        value_null();
    field_int64("age", o->age);
    field_int64("wornMask", o->where == OBJ_MIGRATING ? 0 : o->owornmask);
    field_int64("propertiesMask", 0);
    field_int("nutritionRemaining", o->oeaten);
    field_int("timersAttached", o->timed);
    key("condition");
    begin_map();
    field_int("primaryDamage", o->oeroded);
    field_int("secondaryDamage", o->oeroded2);
    field_bool("damageProof", o->oerodeproof);
    field_int("rechargeCount", o->recharged);
    field_bool("onIce", o->otyp == CORPSE && o->recharged);
    field_bool("locked", c.broken == 1 && o->olocked);
    field_bool("broken", c.broken && o->obroken);
    field_bool("hazardActive", c.hazard && o->otrapped);
    end_map();
    field_bool("blessed", o->blessed);
    field_bool("cursed", o->cursed);
    field_bool("knownExact", o->known);
    field_bool("knownDescription", o->dknown);
    field_bool("knownBuc", o->bknown);
    field_bool("knownErosionProof", o->rknown);
    field_bool("knownContents", o->cknown);
    field_bool("knownLock", o->lknown);
    field_bool("knownTrap", o->tknown);
    field_bool("unpaid", o->unpaid);
    field_bool("noCharge", o->no_charge);
    field_bool("lit", o->lamplit);
    field_bool("greased", o->greased);
    field_bool("globby", o->globby);
    field_bool("pickedUpPreviously", o->pickup_prev);
    field_bool("ghostly", o->ghostly);
    field_str("lossReason", losses[o->how_lost <= 4 ? o->how_lost : 0]);
    field_str("nameSource", !has_oname(o) ? "none" : o->oartifact ? "artifact"
                     : o->ghostly ? "bones" : "player");
    key("contents");
    begin_list();
    for (in = o->cobj; in; in = in->nobj)
        value_id("object", in->o_id);
    end_list();
    put_object_state(o, &unmodeled_spe);
    key("extra");
    begin_map();
    field_str("givenName", has_oname(o) ? ONAME(o) : (char *) 0);
    key("attachedMonster");
    if (has_omonst(o))
        put_monster_record(OMONST(o), TRUE);
    else
        value_null();
    key("associatedIdentity");
    if (has_omid(o) && OMID(o) && !o->globby)
        value_id("monster", OMID(o));
    else
        value_null();
    key("billingWeight");
    if (has_omid(o) && OMID(o) && o->globby)
        value_int(OMID(o));
    else
        value_null();
    end_map();
    key("unmodeledState");
    begin_map();
    if (unmodeled_spe != NO_SPE)
        field_int("spe", unmodeled_spe);
    if (LSK_OBJDEF[like].state == LSK_SK_POTION_ORIGIN
        && o->fromsink != 0 && o->fromsink != 1)
        field_int("corpsenm", o->corpsenm);
    if (o->otrapped && !c.hazard)
        field_int("otrapped", 1);
    if (o->obroken && !c.broken)
        field_int("obroken", 1);
    if (o->olocked && c.broken != 1)
        field_int("olocked", 1);
    if (o->bypass)
        field_int("bypass", 1);
    if (o->usecount && objects[like].oc_class != SPBOOK_CLASS)
        field_int("usecount", o->usecount);
    end_map();
    key("extensions");
    begin_map();
    if (o->otyp == SADDLE && o->where != OBJ_MIGRATING
        && o->corpsenm != NON_PM) {
        /* corpsenm overloaded: the m_id of the steed that wore it */
        key("org.nethack.saddle-carrier-history");
        begin_map();
        key("formerCarrier"), value_id("monster", o->corpsenm);
        end_map();
    }
    end_map();
    end_map();
}

/* an object and everything inside it, into the current entities map */
static void
put_object_tree(struct obj *o)
{
    struct obj *in;
    char b[32];

    Sprintf(b, "object:%u", o->o_id);
    key(b);
    put_object_record(o);
    for (in = o->cobj; in; in = in->nobj)
        put_object_tree(in);
}
