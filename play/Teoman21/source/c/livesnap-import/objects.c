/* ---- 7: objects ------------------------------------------------------------ */

/* An object from its record, not yet anywhere (placed by place_objects). */
static struct obj *
read_object(struct jv *r)
{
    struct obj *o = newobj();
    struct jv *c = json_member(r, "condition"), *x = json_member(r, "extra"),
              *um = json_member(r, "unmodeledState"), *carrier;
    int otyp = otyp_of(get_str(r, "type")), like, kind, spe = 0;
    const char *s, *let;
    static const char *const losses[] = { "none", "other", "dropped",
                                          "stolen", "destroyed" };

    *o = cg.zeroobj;
    if (otyp < 0)
        otyp = STRANGE_OBJECT;
    like = otyp < NUM_OBJECTS ? otyp : ext_like_otyp(otyp);
    o->o_id = (unsigned) id_number(json_member(r, "id"));
    o->otyp = otyp;
    o->oclass = objects[otyp].oc_class;
    o->where = OBJ_FREE;
    /* as mksobj leaves it: NON_PM, 0 where the field is a flag, and a
       glob's monster from its type (the record has no species for it) */
    o->corpsenm = (otyp == LOADSTONE || otyp == BOULDER) ? 0 : NON_PM;
    if (otyp >= GLOB_OF_GRAY_OOZE && otyp <= GLOB_OF_BLACK_PUDDING)
        o->corpsenm = PM_GRAY_OOZE + (otyp - GLOB_OF_GRAY_OOZE);
    o->quan = get_long(r, "quantity");
    o->owt = get_int(r, "weight");
    let = get_str(r, "inventoryLetter");
    o->invlet = let ? *let : 0;
    o->oartifact = artifact_of(get_str(r, "artifact"));
    o->age = get_long(r, "age");
    o->owornmask = get_long(r, "wornMask");
    o->oeaten = get_int(r, "nutritionRemaining");
    o->timed = get_int(r, "timersAttached");
    o->oeroded = get_int(c, "primaryDamage");
    o->oeroded2 = get_int(c, "secondaryDamage");
    o->oerodeproof = get_bool(c, "damageProof");
    o->recharged = get_int(c, "rechargeCount");
    if (get_bool(c, "onIce") && !o->recharged)
        o->recharged = 1;
    o->olocked = get_bool(c, "locked") || get_bool(um, "olocked");
    o->obroken = get_bool(c, "broken") || get_bool(um, "obroken");
    o->otrapped = get_bool(c, "hazardActive") || get_bool(um, "otrapped");
    o->blessed = get_bool(r, "blessed");
    o->cursed = get_bool(r, "cursed");
    o->known = get_bool(r, "knownExact");
    o->dknown = get_bool(r, "knownDescription");
    o->bknown = get_bool(r, "knownBuc");
    o->rknown = get_bool(r, "knownErosionProof");
    o->cknown = get_bool(r, "knownContents");
    o->lknown = get_bool(r, "knownLock");
    o->tknown = get_bool(r, "knownTrap");
    o->unpaid = get_bool(r, "unpaid");
    o->no_charge = get_bool(r, "noCharge");
    o->lamplit = get_bool(r, "lit");
    o->greased = get_bool(r, "greased");
    o->globby = get_bool(r, "globby");
    o->pickup_prev = get_bool(r, "pickedUpPreviously");
    o->ghostly = get_bool(r, "ghostly");
    o->how_lost = (s = get_str(r, "lossReason")) ? key_index_in(losses, SIZE(losses), s) : 0;
    if (o->how_lost > 4)
        o->how_lost = 0;
    o->bypass = get_bool(um, "bypass");
    if (!get_int(r, "studyCount"))
        o->usecount = get_int(um, "usecount");

    /* the type-selected fields (livesnap.c put_object_state) */
    kind = LSK_OBJDEF[like].state;
    switch (kind) {
    case LSK_SK_ENCHANTMENT:
        spe = get_int(r, "enchantment");
        break;
    case LSK_SK_CHARGES:
        spe = get_int(r, "charges");
        break;
    case LSK_SK_CORPSE:
    case LSK_SK_FIGURINE:
    case LSK_SK_STATUE:
        o->corpsenm = mndx_of(get_str(r, "species"));
        s = get_str(r, "gender");
        spe = !s ? 0 : !strcmp(s, "male") ? CORPSTAT_MALE
              : !strcmp(s, "female") ? CORPSTAT_FEMALE
              : !strcmp(s, "neuter") ? CORPSTAT_NEUTER : 0;
        if (kind == LSK_SK_STATUE && get_bool(r, "historic"))
            spe |= CORPSTAT_HISTORIC;
        break;
    case LSK_SK_EGG:
        o->corpsenm = mndx_of(get_str(r, "species"));
        spe = get_bool(r, "laidByHero") ? 1 : get_bool(r, "royalJellyUpgraded") ? 2 : 0;
        break;
    case LSK_SK_TIN:
        o->corpsenm = mndx_of(get_str(r, "species"));
        s = get_str(r, "tinContents");
        if (s && !strcmp(s, "spinach")) {
            spe = 1;
        } else {
            int prep = key_index(LSK_TIN_PREP, get_str(r, "preparation"));

            spe = prep >= 0 ? -(prep + 1) : 0;
        }
        break;
    case LSK_SK_FRUIT:
        spe = (int) id_number(json_member(r, "fruit"));
        break;
    case LSK_SK_CANDY_WRAPPER:
        spe = key_index(LSK_CANDY, get_str(r, "wrapper"));
        if (spe < 0)
            spe = 0;
        break;
    case LSK_SK_TOWEL:
        spe = get_int(r, "wetness");
        break;
    case LSK_SK_CANDELABRUM:
        spe = get_int(r, "attachedCandles");
        break;
    case LSK_SK_MAGIC_LAMP:
        spe = get_bool(r, "djinniPresent");
        break;
    case LSK_SK_SPECIAL_CONTAINER:
        s = get_str(r, "specialContents");
        spe = !s ? 0 : !strcmp(s, "Schrodinger's cat") ? 1
              : !strcmp(s, "royal coffers") ? 2 : 0;
        break;
    case LSK_SK_LEASH:
        o->leashmon = (unsigned) id_number(json_member(r, "leashedMonster"));
        break;
    case LSK_SK_POTION_ORIGIN:
        o->fromsink = get_bool(r, "fromSink");
        break;
    case LSK_SK_SPELLBOOK_STUDY:
    case LSK_SK_NOVEL:
        if (kind == LSK_SK_NOVEL)
            o->novelidx = get_int(r, "novelIndex");
        o->spestudied = get_int(r, "studyCount");
        break;
    case LSK_SK_SCARE_MONSTER_SCROLL:
        s = get_str(r, "pickupState");
        spe = s && !strcmp(s, "picked up");
        break;
    case LSK_SK_MAIL_SCROLL:
        s = get_str(r, "provenance");
        spe = !s ? 0 : !strcmp(s, "bones or wish") ? 1
              : !strcmp(s, "written") ? 2 : 0;
        break;
    case LSK_SK_VENOM:
        spe = get_bool(r, "createdByHero");
        break;
    case LSK_SK_LIGHT_ORIGIN:
        spe = !get_bool(r, "transformedFromSpecialLight");
        break;
    case LSK_SK_STACK_VARIANT:
        spe = get_int(r, "stackVariant");
        break;
    default:
        break;
    }
    if (json_member(um, "spe")->t == 'n') /* outside the typed field's range */
        spe = get_int(um, "spe");
    o->spe = spe;
    if (json_member(um, "corpsenm")->t == 'n')
        o->corpsenm = get_int(um, "corpsenm");
    carrier = json_member(json_member(json_member(r, "extensions"), "org.nethack.saddle-carrier-history"),
                "formerCarrier");
    if (otyp == SADDLE && carrier->t == 's')
        o->corpsenm = (int) id_number(carrier); /* the m_id of its last steed */

    /* the attached extras */
    if ((s = get_str(x, "givenName")) != 0)
        new_oname(o, (int) strlen(s) + 1), Strcpy(ONAME(o), s);
    if (json_member(x, "associatedIdentity")->t == 's') {
        newomid(o);
        OMID(o) = (unsigned) id_number(json_member(x, "associatedIdentity"));
    } else if (json_member(x, "billingWeight")->t == 'n') {
        newomid(o);
        OMID(o) = (unsigned) get_int(x, "billingWeight");
    }
    remember(&objmap, &nobjs, &capobjs, o->o_id, o);
    return o;
}

static struct monst *read_monster(struct jv *, boolean nested);

/* what read_object leaves for later: an attached monster (a corpse's or
   statue's), read once the monster types are known */
static void
read_object_monster(struct obj *o, struct jv *r)
{
    struct jv *m = json_member(json_member(r, "extra"), "attachedMonster");

    if (m->t == 'o') {
        struct monst *mm = read_monster(m, TRUE);

        newomonst(o);
        *OMONST(o) = *mm;
        free(mm);
    }
}
