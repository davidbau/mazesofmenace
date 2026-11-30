// Phase Two entry point. Base gameplay uses the incremental native driver.
// Portable restoration installs native owners without input replay or newgame.
export { createEngineSession as createSession, importEngineLivesnap as importLivesnap } from './js/phase2_session.js';
