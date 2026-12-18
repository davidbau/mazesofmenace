// Module selection can change the catalogue after the stock macros are bound.
export function extendSpecies(env, services) {
    const stock = env.ismnum;
    if (services.extensionMonster)
        env.ismnum = n => stock(n) || Number(!!services.extensionMonster(n));
}
