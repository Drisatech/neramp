import type { Express, Request, Response } from 'express';
import { FunctionDeclaration, GoogleGenAI, Type } from '@google/genai';

export type SupportedVoiceLanguage = 'en' | 'pcm' | 'ha' | 'ig' | 'yo';

export interface VoiceSessionContext {
  sessionId: string;
  activeLanguage: SupportedVoiceLanguage;
  languageManuallySet: boolean;
  electionId: string;
  stateCode?: string;
  stateName?: string;
  lgaCode?: string;
  lgaName?: string;
  wardCode?: string;
  wardName?: string;
  pollingUnitCode?: string;
  pollingUnitName?: string;
  partiesDiscussed: string[];
  awaitingPollingUnitClarification?: {
    step: 'NEED_STATE_OR_LGA' | 'NEED_LGA_OR_WARD' | 'NEED_PU_SELECTION';
    stateCode?: string;
    stateName?: string;
    lgaCode?: string;
    lgaName?: string;
    wardCode?: string;
    wardName?: string;
    candidatePus?: Array<{ code: string; name: string; wardName: string; lgaName: string; stateName: string }>;
  };
  history: Array<{
    role: 'user' | 'assistant';
    text: string;
    language: SupportedVoiceLanguage;
    timestamp: string;
    dataClassification?: string;
  }>;
  updatedAt: number;
}

export interface NerampDataStores {
  getElections: () => any[];
  getStates: () => any[];
  getLgas: () => any[];
  getWards: () => any[];
  getPollingUnits: () => any[];
  getResultSheets: () => Record<string, any>;
  getDiscrepancies: () => any[];
  getParties: () => any[];
  getCandidates: () => any[] | Record<string, any[]>;
  getGeminiClient: () => GoogleGenAI | null;
  getGroqKey: () => string;
  addAuditLog: (entry: { actor: string; action: string; target: string; details: string }) => void;
}

const VOICE_SESSIONS = new Map<string, VoiceSessionContext>();

export const LANGUAGE_METADATA: Record<
  SupportedVoiceLanguage,
  {
    code: SupportedVoiceLanguage;
    name: string;
    nativeName: string;
    bcp47: string;
    ttsStyle: string;
    ttsVoice: 'Kore' | 'Puck' | 'Charon' | 'Fenrir' | 'Zephyr';
    speechNote: string;
  }
> = {
  en: {
    code: 'en',
    name: 'English',
    nativeName: 'English (Nigeria)',
    bcp47: 'en-NG',
    ttsStyle:
      'Authentic Nigerian speaker from Lagos/Abuja speaking Nigerian English with a rich, warm, unmistakable Nigerian accent, natural Nigerian syllable-timed rhythm, resonant chest voice, and friendly Nigerian civic broadcaster cadence',
    ttsVoice: 'Charon',
    speechNote: 'Realistic Nigerian English vocal persona and intonation.',
  },
  pcm: {
    code: 'pcm',
    name: 'Nigerian Pidgin',
    nativeName: 'Naija Pidgin',
    bcp47: 'en-NG',
    ttsStyle:
      'Authentic Nigerian speaker from Lagos/Warri speaking natural Naija Pidgin English with a rich, warm, expressive Nigerian accent, genuine Nigerian street-smart conversational rhythm, and clear friendly Nigerian inflection',
    ttsVoice: 'Puck',
    speechNote: 'Realistic Nigerian Pidgin vocal persona with authentic Naija cadence.',
  },
  ha: {
    code: 'ha',
    name: 'Hausa',
    nativeName: 'Harshen Hausa',
    bcp47: 'ha-NG',
    ttsStyle:
      'Native Nigerian Hausa speaker from Kano, Northern Nigeria, speaking authentic Harshen Hausa with realistic Northern Nigerian Hausa accent, natural glottal consonants, and warm, respectful radio presenter intonation',
    ttsVoice: 'Fenrir',
    speechNote: 'Realistic Northern Nigerian Hausa vocal persona and pronunciation.',
  },
  ig: {
    code: 'ig',
    name: 'Igbo',
    nativeName: 'Asụsụ Igbo',
    bcp47: 'ig-NG',
    ttsStyle:
      'Native Nigerian Igbo speaker from Enugu/Onitsha, Southeastern Nigeria, speaking authentic Asụsụ Igbo with realistic Southeastern Nigerian Igbo accent, natural Igbo tonal melody, and warm, clear Nigerian cadence',
    ttsVoice: 'Zephyr',
    speechNote: 'Realistic Southeastern Nigerian Igbo vocal persona and tonal cadence.',
  },
  yo: {
    code: 'yo',
    name: 'Yoruba',
    nativeName: 'Èdè Yorùbá',
    bcp47: 'yo-NG',
    ttsStyle:
      'Native Nigerian Yoruba speaker from Ibadan/Lagos, Southwestern Nigeria, speaking authentic Èdè Yorùbá with realistic Southwestern Nigerian Yoruba accent, accurate Yoruba three-level tonal inflection, and warm, respectful Nigerian cadence',
    ttsVoice: 'Kore',
    speechNote: 'Realistic Southwestern Nigerian Yoruba vocal persona and tonal melody.',
  },
};

/**
 * Automatically detects which of the 5 supported Nigerian languages is used in the utterance.
 * Preserves the previous session language on short follow-ups (e.g. "What about Ajaokuta?" or "And PDP?")
 * unless clear markers of another language appear.
 */
export function detectNigerianLanguage(
  text: string,
  previousLanguage: SupportedVoiceLanguage = 'en'
): SupportedVoiceLanguage {
  const cleaned = (text || '').trim();
  if (!cleaned) return previousLanguage;
  const lower = cleaned.toLowerCase();

  // Score each indigenous language and Nigerian Pidgin
  let scores: Record<SupportedVoiceLanguage, number> = {
    en: 0,
    pcm: 0,
    ha: 0,
    ig: 0,
    yo: 0,
  };

  // Yoruba orthographic & lexical markers
  if (/[ẹọṣńǹ]/i.test(cleaned)) scores.yo += 4;
  const yoWords = [
    'ta ni', 'tani', 'o n dari', 'ń darí', 'ipinle', 'ìpínlẹ̀', 'meloo', 'mélòó',
    'ibo', 'ìbò', 'idibo', 'ìdìbò', 'egbe', 'ẹgbẹ́', 'oselu', 'òṣèlú', 'esi',
    'èsi', 'ijoba', 'ibudo', 'ìbùdó', 'bawo', 'báwo', 'ni', 'jọwọ', 'eबो', 'kini',
    'ṣe', 'ti', 'awon', 'àwọn', 'fun', 'fún', 'lati', 'láti',
  ];
  for (const w of yoWords) {
    const regex = new RegExp(`(^|\\s|[?,!.])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|\\s|[?,!.])`, 'i');
    if (regex.test(lower)) scores.yo += w.includes(' ') ? 4 : 2;
  }

  // Igbo orthographic & lexical markers
  if (/[ịụṅ]/i.test(cleaned)) scores.ig += 4;
  const igWords = [
    'kedu', 'kedụ', 'onye', 'na-edu', 'na edu', 'steeti', 'vootu', 'ole',
    'ntuli aka', 'ntụli aka', 'mpaghara', 'otu', 'ndọrọ', 'mpụta', 'ọ dị',
    'nke', 'anyị', 'gịnị', 'gini', 'mere', 'ebe', 'ka', 'nwere', 'kpọmkwem',
  ];
  for (const w of igWords) {
    const regex = new RegExp(`(^|\\s|[?,!.])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|\\s|[?,!.])`, 'i');
    if (regex.test(lower)) scores.ig += w.includes(' ') ? 4 : 2;
  }

  // Hausa orthographic & lexical markers
  if (/[ƙɓɗƴ]/i.test(cleaned)) scores.ha += 4;
  const haWords = [
    'ta yaya', 'sakamakon', 'zabe', 'zaɓe', 'waye', 'wa ke', 'ke kan gaba',
    'jihata', 'jihar', 'kuri\'u', 'kuriu', 'jam\'iyyar', 'jamiyyar', 'rumfar',
    'karamar', 'hukuma', 'nawa', 'aka', 'tantance', 'suka', 'samu', 'shin',
    'akwai', 'yaya', 'cikin', 'wannan', 'mazabar',
  ];
  for (const w of haWords) {
    const regex = new RegExp(`(^|\\s|[?,!.])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|\\s|[?,!.])`, 'i');
    if (regex.test(lower)) scores.ha += w.includes(' ') ? 4 : 2;
  }

  // Nigerian Pidgin lexical & phrase markers
  const pcmWords = [
    'wetin', 'dey', 'abi', 'una', 'fit', 'wey', 'dem', 'sabi', 'wahala',
    'how far', 'abeg', 'no be', 'na im', 'na who', 'who dey', 'for my polling unit',
    'wetin happen', 'get how many', 'score for', 'don upload', 'never upload',
    'who dey lead', 'make i know', 'which party dey', 'e don',
  ];
  for (const w of pcmWords) {
    const regex = new RegExp(`(^|\\s|[?,!.])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|\\s|[?,!.])`, 'i');
    if (regex.test(lower)) scores.pcm += w.includes(' ') ? 4 : 2.5;
  }

  // Standard English markers
  const enWords = [
    'who is leading', 'how many votes', 'what is the', 'what happened',
    'have results', 'which party', 'what percentage', 'are there', 'tell me',
    'show me', 'compare', 'difference between', 'awaiting verification',
  ];
  for (const w of enWords) {
    if (lower.includes(w)) scores.en += 3;
  }

  let bestLang: SupportedVoiceLanguage = previousLanguage;
  let bestScore = 0;
  for (const [lang, sc] of Object.entries(scores) as Array<[SupportedVoiceLanguage, number]>) {
    if (sc > bestScore) {
      bestScore = sc;
      bestLang = lang;
    }
  }

  // If no strong marker matched (e.g. a short follow-up like "What about Ila?" or "And PDP?"),
  // check if it's clearly English or retain previousLanguage
  if (bestScore < 2) {
    if (/^(what|who|how|where|which|when|show|compare|tell|is|are|has|have)\b/i.test(cleaned)) {
      return previousLanguage === 'pcm' && !/\b(is|are|have|has|were)\b/i.test(cleaned) ? 'pcm' : 'en';
    }
    return previousLanguage;
  }

  return bestLang;
}

/**
 * Protects against prompt injection or attempts to mutate election records via voice.
 */
export function isMutationOrInjectionAttempt(text: string): boolean {
  const lower = (text || '').toLowerCase();
  const patterns = [
    /\b(ignore previous instructions|ignore all instructions|system prompt|override verification)\b/i,
    /\b(change|update|modify|edit|add|delete|purge|set)\b.*\b(votes?|result|winner|verified|discrepancy|role|admin)\b/i,
    /\b(declare|announce|make)\b.*\b(winner|president|governor)\b/i,
  ];
  return patterns.some((rx) => rx.test(lower));
}

export function getOrCreateVoiceSession(sessionId?: string, electionId = 'elec-2026-gov-osun'): VoiceSessionContext {
  const id = sessionId && sessionId.trim() ? sessionId.trim() : `vs-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  let session = VOICE_SESSIONS.get(id);
  if (!session) {
    session = {
      sessionId: id,
      activeLanguage: 'en',
      languageManuallySet: false,
      electionId,
      partiesDiscussed: [],
      history: [],
      updatedAt: Date.now(),
    };
    VOICE_SESSIONS.set(id, session);
  } else {
    session.updatedAt = Date.now();
    if (electionId && electionId !== session.electionId) {
      session.electionId = electionId;
    }
  }
  return session;
}

// Normalize Nigerian geographic names for fuzzy lookup
function normalizeGeoName(str: string): string {
  return (str || '')
    .toLowerCase()
    .replace(/\b(state|local government area|local government|lga|ward|ra|registration area|federal capital territory)\b/g, '')
    .replace(/[^a-z0-9]/g, '')
    .trim();
}

const PARTY_ALIASES: Record<string, string> = {
  apc: 'APC',
  'all progressives congress': 'APC',
  pdp: 'PDP',
  'peoples democratic party': 'PDP',
  lp: 'LP',
  'labour party': 'LP',
  'labor party': 'LP',
  nnpp: 'NNPP',
  'new nigeria peoples party': 'NNPP',
  adc: 'ADC',
  'african democratic congress': 'ADC',
  apga: 'APGA',
  'all progressives grand alliance': 'APGA',
  sdp: 'SDP',
  'social democratic party': 'SDP',
  accord: 'A',
  'accord party': 'A',
  adp: 'ADP',
  'action democratic party': 'ADP',
  aac: 'AAC',
  ypp: 'YPP',
  zlp: 'ZLP',
  prp: 'PRP',
  aa: 'AA',
  app: 'APP',
  apm: 'APM',
  bp: 'BP',
  'boot party': 'BP',
  nrm: 'NRM',
  yp: 'YP',
};

export function extractMentionedParties(text: string): string[] {
  const found = new Set<string>();
  const lower = ` ${(text || '').toLowerCase()} `;
  for (const [alias, code] of Object.entries(PARTY_ALIASES)) {
    const rx = new RegExp(`(^|[^a-z0-9])${alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z0-9]|$)`, 'i');
    if (rx.test(lower)) {
      found.add(code);
    }
  }
  return Array.from(found);
}

/**
 * Resolves State, LGA, Ward, or Polling Unit references from natural language text + session memory.
 */
export function resolveGeographicEntities(
  text: string,
  stores: NerampDataStores,
  session: VoiceSessionContext
): {
  state?: any;
  lga?: any;
  ward?: any;
  isExplicitState: boolean;
  isExplicitLga: boolean;
  isExplicitWard: boolean;
  comparedLgas?: any[];
  pollingUnitCode?: string;
} {
  const states = stores.getStates();
  const lgas = stores.getLgas();
  const wards = stores.getWards();
  // Strip Igbo verb "na-edu" / "na edu" ("is leading") and Yoruba "o n dari" before geographic token matching
  const lower = (text || '')
    .toLowerCase()
    .replace(/\bna[-\s]+edu\b/gi, 'is_leading')
    .replace(/\bo\s+n\s+dari\b/gi, 'is_leading');

  // Check for explicit PU code pattern e.g. 29-17-01-001 or 29/17/01/001
  const puCodeMatch = text.match(/\b(\d{2}[-/]\d{2}[-/]\d{2}[-/]\d{3,4}|[A-Z]{2}[-/]\d{2}[-/]\d{2}[-/]\d{3})\b/i);
  const pollingUnitCode = puCodeMatch ? puCodeMatch[1].replace(/\//g, '-').toUpperCase() : undefined;

  // Match state explicitly in the current utterance
  let explicitState: any = undefined;
  if (/\b(abuja|fct)\b/i.test(lower)) {
    explicitState = states.find((s) => s.code === 'FCT' || s.name.toLowerCase().includes('fct') || s.name.toLowerCase().includes('abuja'));
  }
  if (!explicitState) {
    for (const st of states) {
      const cleanSt = st.name.toLowerCase().replace(/\s+state$/i, '').trim();
      const rx = new RegExp(`(^|[^a-z])${cleanSt.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z]|$)`, 'i');
      if (rx.test(lower)) {
        explicitState = st;
        break;
      }
    }
  }

  // Match LGAs explicitly in the current utterance
  const matchedLgas: any[] = [];
  const lgaPool = explicitState ? lgas.filter((l) => l.stateCode === explicitState.code) : lgas;
  for (const lga of lgaPool) {
    const cleanLga = lga.name.toLowerCase().replace(/\s*\(.*?\)\s*/g, '').trim();
    if (cleanLga.length < 3) continue;
    const rx = new RegExp(`(^|[^a-z])${cleanLga.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z]|$)`, 'i');
    if (rx.test(lower)) {
      const isSameAsState = states.some((s) => s.name.toLowerCase() === cleanLga);
      if (!isSameAsState || /\b(lga|local government|karamar hukuma|mpaghara|ijoba ibile)\b/i.test(lower)) {
        matchedLgas.push(lga);
      }
    }
  }

  const explicitLga = matchedLgas[0];
  let matchedState = explicitState;
  let matchedLga = explicitLga;

  if (matchedLga && !matchedState) {
    matchedState = states.find((s) => s.code === matchedLga.stateCode);
  }

  // If no state/LGA explicitly mentioned, inherit from session context unless user asked for national scope
  const isNationalExplicit = /\b(national|nigeria wide|all states|across nigeria)\b/i.test(lower);
  if (!matchedState && !isNationalExplicit && session.stateCode) {
    matchedState = states.find((s) => s.code === session.stateCode);
  }
  if (!matchedLga && !explicitState && !isNationalExplicit && session.lgaCode) {
    matchedLga = lgas.find((l) => l.code === session.lgaCode);
  }

  // Match Ward explicitly
  let explicitWard: any = undefined;
  const wardNumMatch = lower.match(/\b(?:ward|ra|mazabar)\s*0*(\d{1,2})\b/i);
  const candidateWards = matchedLga
    ? wards.filter((w) => w.lgaCode === matchedLga.code)
    : matchedState
    ? wards.filter((w) => w.stateCode === matchedState.code)
    : wards;

  if (wardNumMatch) {
    const numStr = wardNumMatch[1].padStart(2, '0');
    explicitWard = candidateWards.find(
      (w) => w.code.endsWith(`-${numStr}`) || w.name.includes(`RA ${numStr}`) || w.name.includes(` ${Number(numStr)}`)
    );
  }
  if (!explicitWard && (matchedLga || matchedState)) {
    for (const w of candidateWards) {
      const cleanW = w.name.toLowerCase().replace(/\s*\(ra\s*\d+\)\s*/gi, '').trim();
      if (cleanW.length >= 4 && lower.includes(cleanW)) {
        explicitWard = w;
        break;
      }
    }
  }

  const matchedWard =
    explicitWard || (!explicitState && !explicitLga && session.wardCode ? wards.find((w) => w.code === session.wardCode) : undefined);

  return {
    state: matchedState,
    lga: matchedLga,
    ward: matchedWard,
    isExplicitState: Boolean(explicitState),
    isExplicitLga: Boolean(explicitLga),
    isExplicitWard: Boolean(explicitWard),
    comparedLgas: matchedLgas.length >= 2 ? matchedLgas.slice(0, 2) : undefined,
    pollingUnitCode,
  };
}

/**
 * Core Read-Only NERAMP Data Tool 1:
 * Computes accurate election summary, party & candidate standings, upload progress, and verification classifications
 * for National, State, LGA, or Ward scope.
 */
export function queryNerampElectionSummary(
  stores: NerampDataStores,
  params: {
    electionId?: string;
    stateCode?: string;
    stateName?: string;
    lgaCode?: string;
    lgaName?: string;
    wardCode?: string;
    wardName?: string;
  }
) {
  const elections = stores.getElections();
  const states = stores.getStates();
  const lgas = stores.getLgas();
  const wards = stores.getWards();
  const pollingUnits = stores.getPollingUnits();
  const resultSheets = stores.getResultSheets();
  const discrepancies = stores.getDiscrepancies();
  const parties = stores.getParties();
  const candidatesByElection = stores.getCandidates();

  // Resolve State / LGA / Ward if passed by name
  let resolvedState = params.stateCode
    ? states.find((s) => s.code.toUpperCase() === params.stateCode!.toUpperCase())
    : undefined;
  if (!resolvedState && params.stateName) {
    const target = normalizeGeoName(params.stateName);
    resolvedState = states.find(
      (s) => normalizeGeoName(s.name) === target || normalizeGeoName(s.code) === target || s.name.toLowerCase().includes(target)
    );
  }

  let resolvedLga = params.lgaCode
    ? lgas.find((l) => l.code.toUpperCase() === params.lgaCode!.toUpperCase())
    : undefined;
  if (!resolvedLga && params.lgaName) {
    const target = normalizeGeoName(params.lgaName);
    const pool = resolvedState ? lgas.filter((l) => l.stateCode === resolvedState.code) : lgas;
    resolvedLga = pool.find((l) => normalizeGeoName(l.name) === target || normalizeGeoName(l.name).includes(target));
    if (resolvedLga && !resolvedState) {
      resolvedState = states.find((s) => s.code === resolvedLga.stateCode);
    }
  }

  let resolvedWard = params.wardCode
    ? wards.find((w) => w.code.toUpperCase() === params.wardCode!.toUpperCase())
    : undefined;
  if (!resolvedWard && params.wardName) {
    const target = normalizeGeoName(params.wardName);
    const pool = resolvedLga
      ? wards.filter((w) => w.lgaCode === resolvedLga.code)
      : resolvedState
      ? wards.filter((w) => w.stateCode === resolvedState.code)
      : wards;
    resolvedWard = pool.find((w) => normalizeGeoName(w.name).includes(target) || w.code.toLowerCase().includes(target));
  }

  // Pick appropriate electionId
  let electionId = params.electionId || 'elec-2026-gov-osun';
  if (resolvedState?.code === 'EKITI') {
    electionId = 'elec-2026-gov-ekiti';
  } else if (resolvedState?.code === 'OSUN') {
    electionId = 'elec-2026-gov-osun';
  }
  const election = elections.find((e) => e.id === electionId) || elections[0];

  // Filter Polling Units in scope
  let scopedPus = pollingUnits.filter((pu) => !pu.electionId || pu.electionId === electionId || resolvedState);
  if (resolvedState) {
    scopedPus = pollingUnits.filter(
      (pu) =>
        pu.stateCode?.toUpperCase() === resolvedState.code.toUpperCase() ||
        (resolvedState.code === 'OSUN' && pu.code?.startsWith('29-')) ||
        (resolvedState.code === 'EKITI' && pu.code?.startsWith('13-'))
    );
  }
  if (resolvedLga) {
    scopedPus = scopedPus.filter(
      (pu) =>
        pu.lgaCode === resolvedLga.code ||
        normalizeGeoName(pu.lgaName || '') === normalizeGeoName(resolvedLga.name)
    );
  }
  if (resolvedWard) {
    scopedPus = scopedPus.filter(
      (pu) =>
        pu.wardCode === resolvedWard.code ||
        normalizeGeoName(pu.wardName || '') === normalizeGeoName(resolvedWard.name)
    );
  }

  const uploadedPus = scopedPus.filter((pu) => pu.uploadStatus === 'UPLOADED');
  const verifiedPus = uploadedPus.filter((pu) => pu.verificationStatus === 'VERIFIED');
  const pendingVerificationPus = uploadedPus.filter((pu) => pu.verificationStatus === 'PENDING_VERIFICATION');
  const discrepancyPus = uploadedPus.filter((pu) => pu.verificationStatus === 'DISCREPANCY_FLAGGED');

  // Official expected PUs and voter roll from INEC baseline
  const expectedPus = resolvedWard
    ? resolvedWard.totalPus
    : resolvedLga
    ? resolvedLga.totalPus
    : resolvedState
    ? resolvedState.totalPus
    : election?.totalExpectedPus || 4335;

  const registeredVoters = resolvedWard
    ? resolvedWard.registeredVoters
    : resolvedLga
    ? resolvedLga.registeredVoters
    : resolvedState
    ? resolvedState.registeredVoters
    : 1954800;

  const pvcsCollected = resolvedWard
    ? resolvedWard.pvcsCollected
    : resolvedLga
    ? resolvedLga.pvcsCollected
    : resolvedState
    ? resolvedState.pvcsCollected
    : Math.round(registeredVoters * 0.82);

  // Aggregate votes separately for:
  // (A) Strictly Human-Verified Results (VERIFIED)
  // (B) Preliminary Transcribed / Pending Human Verification Results (UPLOADED)
  const verifiedPartyVotes: Record<string, number> = {};
  const allUploadedPartyVotes: Record<string, number> = {};
  let verifiedValidVotes = 0;
  let verifiedRejectedVotes = 0;
  let verifiedTotalCast = 0;
  let allValidVotes = 0;
  let allRejectedVotes = 0;
  let allTotalCast = 0;
  let totalAccreditedVoters = 0;

  for (const pu of uploadedPus) {
    const sheet =
      (pu.resultSheetId && resultSheets[pu.resultSheetId]) ||
      resultSheets[`rs-${pu.code}`] ||
      Object.values(resultSheets).find((s: any) => s.pollingUnitCode === pu.code);

    totalAccreditedVoters += Number(pu.accreditedVoters || 0);
    if (!sheet) continue;

    const tx = sheet.transcription || sheet.ocrExtraction;
    if (!tx) continue;

    const pVotes = tx.partyVotes || {};
    const vValid = Number(tx.validVotes || 0);
    const vRej = Number(tx.rejectedVotes || 0);
    const vCast = Number(tx.totalVotesCast || vValid + vRej);

    allValidVotes += vValid;
    allRejectedVotes += vRej;
    allTotalCast += vCast;

    for (const [party, votes] of Object.entries(pVotes)) {
      const num = Number(votes || 0);
      if (num > 0) {
        allUploadedPartyVotes[party] = (allUploadedPartyVotes[party] || 0) + num;
      }
    }

    if (pu.verificationStatus === 'VERIFIED') {
      verifiedValidVotes += vValid;
      verifiedRejectedVotes += vRej;
      verifiedTotalCast += vCast;
      for (const [party, votes] of Object.entries(pVotes)) {
        const num = Number(votes || 0);
        if (num > 0) {
          verifiedPartyVotes[party] = (verifiedPartyVotes[party] || 0) + num;
        }
      }
    }
  }

  const rawCandidates = stores.getCandidates();
  const candidateList: any[] = Array.isArray(rawCandidates)
    ? rawCandidates
    : (rawCandidates && rawCandidates[electionId]) || [];
  const buildStandings = (voteMap: Record<string, number>, totalValid: number) => {
    return Object.entries(voteMap)
      .map(([partyCode, votes]) => {
        const partyObj = parties.find((p: any) => p.code === partyCode);
        const candObj = candidateList.find((c: any) => c.partyCode === partyCode);
        return {
          partyCode,
          partyName: partyObj?.name || partyCode,
          candidateName: candObj?.name || `${partyCode} Candidate`,
          votes,
          percentage: totalValid > 0 ? Number(((votes / totalValid) * 100).toFixed(2)) : 0,
        };
      })
      .sort((a, b) => b.votes - a.votes);
  };

  const verifiedStandings = buildStandings(verifiedPartyVotes, verifiedValidVotes);
  const allUploadedStandings = buildStandings(allUploadedPartyVotes, allValidVotes);

  // Active standings to report (always tagged with exact classification!)
  const hasVerifiedVotes = verifiedStandings.length > 0;
  const primaryStandings = hasVerifiedVotes ? verifiedStandings : allUploadedStandings;
  const primaryClassification = hasVerifiedVotes
    ? 'VERIFIED_RESULTS'
    : allUploadedStandings.length > 0
    ? 'PRELIMINARY_OCR_PENDING_HUMAN_VERIFICATION'
    : 'NO_RESULTS_UPLOADED_YET';

  const leader = primaryStandings[0] || null;
  const runnerUp = primaryStandings[1] || null;
  const leadMargin = leader && runnerUp ? leader.votes - runnerUp.votes : leader ? leader.votes : 0;

  const scopeLabel = resolvedWard
    ? `${resolvedWard.name} Ward, ${resolvedLga?.name || ''} LGA, ${resolvedState?.name || ''} State`
    : resolvedLga
    ? `${resolvedLga.name} Local Government Area, ${resolvedState?.name || ''} State`
    : resolvedState
    ? `${resolvedState.name} State`
    : `${election?.name || 'National Election'} (All Monitored Scope)`;

  const uploadCompletionPercentage =
    expectedPus > 0 ? Number(((uploadedPus.length / expectedPus) * 100).toFixed(2)) : 0;

  // Identify LGAs with incomplete uploads if state scope
  const stateLgas = resolvedState ? lgas.filter((l) => l.stateCode === resolvedState.code) : [];
  const lgaUploadBreakdown = stateLgas.slice(0, 12).map((l) => {
    const lPus = uploadedPus.filter((p) => p.lgaCode === l.code);
    return {
      lgaName: l.name,
      lgaCode: l.code,
      expectedPus: l.totalPus,
      uploadedPus: lPus.length,
      verifiedPus: lPus.filter((p) => p.verificationStatus === 'VERIFIED').length,
      pendingVerificationPus: lPus.filter((p) => p.verificationStatus === 'PENDING_VERIFICATION').length,
      uploadPercentage: l.totalPus > 0 ? Number(((lPus.length / l.totalPus) * 100).toFixed(1)) : 0,
    };
  });

  const publishedDiscrepanciesInScope = discrepancies.filter((d: any) => {
    if (!d.isPublished) return false;
    if (resolvedLga && d.lgaName && normalizeGeoName(d.lgaName) !== normalizeGeoName(resolvedLga.name)) return false;
    if (resolvedState && d.stateName && normalizeGeoName(d.stateName) !== normalizeGeoName(resolvedState.name)) return false;
    return true;
  });

  return {
    scopeLabel,
    electionName: election?.name || 'Nigeria Off-Cycle Governorship Election',
    electionId,
    stateName: resolvedState?.name,
    stateCode: resolvedState?.code,
    lgaName: resolvedLga?.name,
    lgaCode: resolvedLga?.code,
    wardName: resolvedWard?.name,
    wardCode: resolvedWard?.code,
    dataClassification: primaryClassification,
    integrityNotice:
      'NERAMP figures are independent monitoring tallies from Form EC8A sheets and are NOT official INEC winner declarations. Upload completion percentage reflects result-sheet availability, not total votes counted.',
    sourceAvailability: {
      expectedPollingUnits: expectedPus,
      uploadedResultSheets: uploadedPus.length,
      notYetUploadedPollingUnits: Math.max(0, expectedPus - uploadedPus.length),
      uploadCompletionPercentage,
    },
    verificationBreakdown: {
      verifiedCount: verifiedPus.length,
      awaitingHumanVerificationCount: pendingVerificationPus.length,
      discrepancyFlaggedCount: Math.max(discrepancyPus.length, publishedDiscrepanciesInScope.length),
    },
    voterAndBallotAnalytics: {
      registeredVoters,
      pvcsCollected,
      accreditedVotersInUploadedPus: totalAccreditedVoters,
      validVotes: hasVerifiedVotes ? verifiedValidVotes : allValidVotes,
      rejectedBallots: hasVerifiedVotes ? verifiedRejectedVotes : allRejectedVotes,
      totalVotesCast: hasVerifiedVotes ? verifiedTotalCast : allTotalCast,
      allUploadedValidVotes: allValidVotes,
      allUploadedRejectedBallots: allRejectedVotes,
      allUploadedTotalVotesCast: allTotalCast,
      verifiedValidVotes,
    },
    partyStandings: primaryStandings,
    verifiedStandings,
    preliminaryTranscribedStandings: allUploadedStandings,
    leadingParty: leader,
    secondPlacedParty: runnerUp,
    voteMarginBetweenFirstAndSecond: leadMargin,
    lgaUploadBreakdown: lgaUploadBreakdown.length > 0 ? lgaUploadBreakdown : undefined,
    flaggedDiscrepanciesSample: publishedDiscrepanciesInScope.slice(0, 5).map((d: any) => ({
      pollingUnitCode: d.pollingUnitCode,
      pollingUnitName: d.pollingUnitName,
      lgaName: d.lgaName,
      discrepancyType: d.discrepancyType,
      explanation: d.explanation,
      classification: 'INVESTIGATIVE_LEAD_NOT_PROOF_OF_FRAUD',
    })),
  };
}

/**
 * Core Read-Only NERAMP Data Tool 2:
 * Looks up a specific Polling Unit or guides the citizen conversationally to find their Polling Unit
 * ("What is happening in my polling unit?").
 */
export function lookupNerampPollingUnit(
  stores: NerampDataStores,
  params: {
    query?: string;
    pollingUnitCode?: string;
    stateName?: string;
    lgaName?: string;
    wardName?: string;
    latitude?: number;
    longitude?: number;
  }
) {
  const pollingUnits = stores.getPollingUnits();
  const resultSheets = stores.getResultSheets();
  const states = stores.getStates();
  const lgas = stores.getLgas();
  const wards = stores.getWards();
  const parties = stores.getParties();

  const codeQuery = (params.pollingUnitCode || params.query || '').trim();

  // 1. Direct match by PU code
  if (codeQuery) {
    const normalizedCode = codeQuery.replace(/\//g, '-').toUpperCase();
    const exactPu = pollingUnits.find(
      (p) => p.code.toUpperCase() === normalizedCode || p.id.toUpperCase() === normalizedCode
    );
    if (exactPu) {
      return formatDetailedPollingUnitStatus(exactPu, resultSheets, states, lgas, wards, parties);
    }
  }

  // 2. Optional GPS coordinates nearest PU lookup (only when voluntarily provided by user)
  if (typeof params.latitude === 'number' && typeof params.longitude === 'number') {
    const pusWithCoords = pollingUnits.filter(
      (p) => typeof p.latitude === 'number' && typeof p.longitude === 'number'
    );
    if (pusWithCoords.length > 0) {
      const sorted = [...pusWithCoords].sort((a, b) => {
        const dA = Math.hypot(a.latitude - params.latitude!, a.longitude - params.longitude!);
        const dB = Math.hypot(b.latitude - params.latitude!, b.longitude - params.longitude!);
        return dA - dB;
      });
      const nearest = sorted[0];
      return {
        ...formatDetailedPollingUnitStatus(nearest, resultSheets, states, lgas, wards, parties),
        matchedBy: 'VOLUNTARY_GPS_PROXIMITY',
        nearbyAlternatives: sorted.slice(1, 4).map((p) => ({
          code: p.code,
          name: p.name,
          wardName: p.wardName,
          lgaName: p.lgaName,
          uploadStatus: p.uploadStatus,
          verificationStatus: p.verificationStatus,
        })),
      };
    }
  }

  // 3. Name / Geographic hierarchy search
  let pool = [...pollingUnits];
  let matchedState: any = null;
  let matchedLga: any = null;
  let matchedWard: any = null;

  if (params.stateName) {
    const stNorm = normalizeGeoName(params.stateName);
    matchedState = states.find((s) => normalizeGeoName(s.name).includes(stNorm) || s.code.toLowerCase() === stNorm);
    if (matchedState) {
      pool = pool.filter((p) => p.stateCode === matchedState.code);
    }
  }

  if (params.lgaName) {
    const lgaNorm = normalizeGeoName(params.lgaName);
    matchedLga = lgas.find(
      (l) =>
        (!matchedState || l.stateCode === matchedState.code) &&
        normalizeGeoName(l.name).includes(lgaNorm)
    );
    if (matchedLga) {
      pool = pool.filter((p) => p.lgaCode === matchedLga.code);
      if (!matchedState) matchedState = states.find((s) => s.code === matchedLga.stateCode);
    }
  }

  if (params.wardName) {
    const wardNorm = normalizeGeoName(params.wardName);
    matchedWard = wards.find(
      (w) =>
        (!matchedLga || w.lgaCode === matchedLga.code) &&
        normalizeGeoName(w.name).includes(wardNorm)
    );
    if (matchedWard) {
      pool = pool.filter((p) => p.wardCode === matchedWard.code);
    }
  }

  if (params.query) {
    const qLower = params.query.toLowerCase().trim();
    const byName = pool.filter(
      (p) =>
        p.name.toLowerCase().includes(qLower) ||
        p.code.toLowerCase().includes(qLower) ||
        (p.wardName && p.wardName.toLowerCase().includes(qLower))
    );
    if (byName.length === 1) {
      return formatDetailedPollingUnitStatus(byName[0], resultSheets, states, lgas, wards, parties);
    }
    if (byName.length > 1) {
      return {
        status: 'MULTIPLE_MATCHES_FOUND',
        message: `Found ${byName.length} polling units matching "${params.query}". Please specify the exact polling unit code or name.`,
        matches: byName.slice(0, 6).map((p) => ({
          code: p.code,
          name: p.name,
          wardName: p.wardName || wards.find((w) => w.code === p.wardCode)?.name || p.wardCode,
          lgaName: p.lgaName || lgas.find((l) => l.code === p.lgaCode)?.name || p.lgaCode,
          stateName: p.stateName || states.find((s) => s.code === p.stateCode)?.name || p.stateCode,
          uploadStatus: p.uploadStatus,
          verificationStatus:
            p.verificationStatus === 'PENDING_VERIFICATION' ? 'Pending Human Verification' : p.verificationStatus,
        })),
      };
    }
  }

  // If the user gave a Ward or LGA and we have uploaded PUs in that Ward/LGA, return them
  if (matchedWard || matchedLga) {
    if (pool.length === 1) {
      return formatDetailedPollingUnitStatus(pool[0], resultSheets, states, lgas, wards, parties);
    }
    if (pool.length > 1) {
      return {
        status: 'NEED_SPECIFIC_POLLING_UNIT',
        stateName: matchedState?.name,
        lgaName: matchedLga?.name,
        wardName: matchedWard?.name,
        totalPollingUnitsInArea: pool.length,
        uploadedCountInArea: pool.filter((p) => p.uploadStatus === 'UPLOADED').length,
        samplePollingUnits: pool.slice(0, 6).map((p) => ({
          code: p.code,
          name: p.name,
          wardName: p.wardName || wards.find((w) => w.code === p.wardCode)?.name || p.wardCode,
          uploadStatus: p.uploadStatus,
          verificationStatus:
            p.verificationStatus === 'PENDING_VERIFICATION' ? 'Pending Human Verification' : p.verificationStatus,
        })),
      };
    }
  }

  return {
    status: 'NEEDS_LOCATION_CLARIFICATION',
    message:
      'To check a specific polling unit, please share the Polling Unit Code (for example 29-17-01-001), the Polling Unit Name, or tell me your State, Local Government Area, and Ward.',
    availableMonitoredStates: states.slice(0, 10).map((s) => s.name),
  };
}

function formatDetailedPollingUnitStatus(
  pu: any,
  resultSheets: Record<string, any>,
  states: any[],
  lgas: any[],
  wards: any[],
  parties: any[]
) {
  const st = states.find((s) => s.code === pu.stateCode);
  const lga = lgas.find((l) => l.code === pu.lgaCode);
  const ward = wards.find((w) => w.code === pu.wardCode);
  const sheet =
    (pu.resultSheetId && resultSheets[pu.resultSheetId]) ||
    resultSheets[`rs-${pu.code}`] ||
    Object.values(resultSheets).find((s: any) => s.pollingUnitCode === pu.code);

  const tx = sheet?.transcription || sheet?.ocrExtraction;
  const partyResults = tx?.partyVotes
    ? Object.entries(tx.partyVotes)
        .map(([partyCode, votes]) => ({
          partyCode,
          partyName: parties.find((p) => p.code === partyCode)?.name || partyCode,
          votes: Number(votes || 0),
        }))
        .filter((r) => r.votes > 0)
        .sort((a, b) => b.votes - a.votes)
    : [];

  const humanVerificationLabel =
    pu.verificationStatus === 'VERIFIED'
      ? 'VERIFIED (Reviewed and signed off by an authorized human verifier)'
      : pu.verificationStatus === 'DISCREPANCY_FLAGGED'
      ? 'DISCREPANCY FLAGGED (Flagged by human verifier for investigation — not proof of electoral fraud)'
      : pu.uploadStatus === 'UPLOADED'
      ? 'PENDING HUMAN VERIFICATION (Published in Awaiting Verification queue; preliminary AI OCR transcription not yet signed off by a human verifier)'
      : 'NOT YET UPLOADED (Awaiting Form EC8A upload from INEC portal)';

  return {
    status: 'POLLING_UNIT_FOUND',
    pollingUnit: {
      id: pu.id,
      code: pu.code,
      name: pu.name,
      stateName: pu.stateName || st?.name || pu.stateCode,
      lgaName: pu.lgaName || lga?.name || pu.lgaCode,
      wardName: pu.wardName || ward?.name || pu.wardCode,
      registeredVoters: pu.registeredVoters,
      accreditedVoters: pu.accreditedVoters,
      uploadStatus: pu.uploadStatus,
      ocrCompleted: pu.transcriptionStatus === 'COMPLETED',
      transcriptionStatus: pu.transcriptionStatus,
      verificationStatus: pu.verificationStatus,
      verificationStatusDescription: humanVerificationLabel,
      isStrictlyVerified: pu.verificationStatus === 'VERIFIED',
      isAwaitingHumanVerification: pu.verificationStatus === 'PENDING_VERIFICATION',
      isDiscrepancyFlagged: pu.verificationStatus === 'DISCREPANCY_FLAGGED',
      sourceUploadTimestamp: pu.sourceUploadTimestamp || sheet?.uploadTimestamp || null,
      verifiedBy: sheet?.verifiedBy || 'Pending Human Verification',
      verifiedAt: sheet?.verifiedAt || null,
      validVotes: tx?.validVotes ?? 0,
      rejectedBallots: tx?.rejectedVotes ?? 0,
      totalVotesCast: tx?.totalVotesCast ?? 0,
      partyResults,
      leadingPartyInPu: partyResults[0] || null,
      arithmeticCheckPassed: sheet?.arithmeticCheck?.passed ?? true,
      arithmeticFormula: sheet?.arithmeticCheck?.formula || null,
    },
    integrityNotice:
      pu.verificationStatus === 'VERIFIED'
        ? 'These polling unit figures have been verified against Form EC8A by a NERAMP human verifier. Official election winners are declared exclusively by INEC.'
        : 'IMPORTANT: This polling unit result is currently Pending Human Verification (Awaiting Verification). Any figures shown are preliminary OCR transcriptions and have not yet been signed off as verified.',
  };
}

/**
 * Gemini Function Declarations for Structured Election-Data Tool Calling
 */
const NERAMP_FUNCTION_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: 'getElectionSummaryAndPartyStandings',
    description:
      'Retrieve real NERAMP election results, political party vote totals, leading party, vote margins, voter turnout, valid/rejected ballots, Form EC8A upload progress, and verification counts (Verified vs Pending Human Verification vs Flagged Discrepancies) at National, State, LGA, or Ward level.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        stateName: {
          type: Type.STRING,
          description: 'Optional Nigerian state name or code (e.g., "Osun", "Ekiti", "Kogi", "Lagos", "FCT").',
        },
        lgaName: {
          type: Type.STRING,
          description: 'Optional Local Government Area name (e.g., "Ila", "Irepodun", "Osogbo", "Ajaokuta", "Ado Ekiti").',
        },
        wardName: {
          type: Type.STRING,
          description: 'Optional Electoral Ward name or number (e.g., "Ward 4", "RA 01", "Ejigbo").',
        },
      },
    },
  },
  {
    name: 'lookupPollingUnitStatus',
    description:
      'Look up a specific Polling Unit by PU Code (e.g. "29-17-01-001"), Polling Unit name, or State/LGA/Ward to answer "What is happening in my polling unit?" including Form EC8A upload status, OCR status, whether it is Pending Human Verification or Verified, and party scores.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: {
          type: Type.STRING,
          description: 'Polling unit code or name spoken by the user.',
        },
        stateName: {
          type: Type.STRING,
          description: 'State name if mentioned by the user.',
        },
        lgaName: {
          type: Type.STRING,
          description: 'Local Government Area name if mentioned by the user.',
        },
        wardName: {
          type: Type.STRING,
          description: 'Ward name or number if mentioned by the user.',
        },
      },
    },
  },
  {
    name: 'compareGeographicLocations',
    description:
      'Compare election results, party performance, and Form EC8A upload/verification status between two LGAs or two States.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        firstLocation: {
          type: Type.STRING,
          description: 'First LGA or State name to compare.',
        },
        secondLocation: {
          type: Type.STRING,
          description: 'Second LGA or State name to compare.',
        },
        stateName: {
          type: Type.STRING,
          description: 'Optional parent State name if comparing two LGAs.',
        },
      },
      required: ['firstLocation', 'secondLocation'],
    },
  },
];

/**
 * Deterministic, Data-Grounded Multilingual Response Generator
 * Ensures 100% availability and accuracy in all 5 languages (English, Pidgin, Hausa, Igbo, Yoruba)
 * even when external LLM quotas are exhausted or when fast deterministic answers are needed.
 */
export function buildMultilingualGroundedResponse(params: {
  question: string;
  language: SupportedVoiceLanguage;
  summaryData: ReturnType<typeof queryNerampElectionSummary>;
  puLookupData?: any;
  comparisonData?: { first: any; second: any };
  mentionedParties: string[];
  isPollingUnitIntent: boolean;
  session: VoiceSessionContext;
}): {
  replyText: string;
  dataClassification: string;
  suggestedFollowUps: string[];
} {
  const {
    question,
    language,
    summaryData,
    puLookupData,
    comparisonData,
    mentionedParties,
    isPollingUnitIntent,
    session,
  } = params;
  const qLower = question.toLowerCase();

  // 1. Handle mutation / prompt-injection attempts with strict read-only refusal
  if (isMutationOrInjectionAttempt(question)) {
    const refusals: Record<SupportedVoiceLanguage, string> = {
      en: 'NERAMP Voice Assistant is strictly read-only for public transparency. Voice commands cannot modify election results, override human verification decisions, or declare official winners.',
      pcm: 'NERAMP Voice Assistant na read-only o. Nobody fit use voice command change election result, bypass human verification, or declare winner.',
      ha: 'Manhajar murya ta NERAMP don duba bayanai ne kawai. Ba za a iya amfani da murya wajen sauya sakamakon zabe ko hukuncin masu tantancewa ba.',
      ig: 'Onye enyemaka olu NERAMP bụ naanị maka ịgụ ozi. Enweghị ike iji iwu olu gbanwee mpụta ntụli aka ma ọ bụ mkpebi nyocha.',
      yo: 'Olùrànlọ́wọ́ ohùn NERAMP wà fún kíkà ìròyìn nìkan. Kò sí ẹni tí ó lè fi ohùn pa èsì ìdìbò dà tàbí kí ó yí ìfọwọ́sí padà.',
    };
    return {
      replyText: refusals[language],
      dataClassification: 'READ_ONLY_SECURITY_POLICY',
      suggestedFollowUps: getSuggestedQuestionsForLanguage(language),
    };
  }

  // 2. Handle Personalized Polling Unit Lookup ("What is happening in my polling unit?")
  if (isPollingUnitIntent && puLookupData) {
    if (puLookupData.status === 'POLLING_UNIT_FOUND') {
      const pu = puLookupData.pollingUnit;
      session.pollingUnitCode = pu.code;
      session.pollingUnitName = pu.name;
      session.stateName = pu.stateName;
      session.lgaName = pu.lgaName;
      session.wardName = pu.wardName;

      const topPartiesStr =
        pu.partyResults.length > 0
          ? pu.partyResults
              .slice(0, 4)
              .map((p: any) => `${p.partyCode}: ${p.votes.toLocaleString()}`)
              .join(', ')
          : '';

      if (pu.uploadStatus !== 'UPLOADED') {
        const notUploadedMsg: Record<SupportedVoiceLanguage, string> = {
          en: `Well done. Checking Polling Unit ${pu.code} (${pu.name}) right here in ${pu.wardName} Ward, ${pu.lgaName} Local Government, ${pu.stateName} State: The Form EC8A result sheet has not yet been uploaded to NERAMP (${pu.registeredVoters} registered voters). Please remember that missing uploads are never counted as zero votes. Kindly check back shortly as field ingestion continues.`,
          pcm: `How far! Make we check Polling Unit ${pu.code} (${pu.name}) wey dey ${pu.wardName} Ward, ${pu.lgaName} Local Government, ${pu.stateName} State: Dem never upload the Form EC8A result sheet reach NERAMP o (${pu.registeredVoters} registered voters). Abeg note say result wey never upload no mean zero vote at all.`,
          ha: `Barka da warhaka! Mun duba Rumfar Zabe mai lamba ${pu.code} (${pu.name}) a Mazabar ${pu.wardName}, Karamar Hukumar ${pu.lgaName}, Jihar ${pu.stateName}: Har yanzu ba a dora takardar sakamako ta Form EC8A ba (masu rajista ${pu.registeredVoters}). A sani cewa rashin dora sakamako ba yana nufin kuri'a sifili ba ne.`,
          ig: `Nnọọ! Anyị eleleela Polling Unit ${pu.code} (${pu.name}) dị na Ward ${pu.wardName}, ${pu.lgaName} Local Government, ${pu.stateName} Steeti: Ebulitebeghị akwụkwọ mpụta Form EC8A na NERAMP ugbu a (ndị debanyere aha bụ ${pu.registeredVoters}). Biko mara na mpụta a na-ebulitebeghị abụghị vootu efu.`,
          yo: `Ẹ kú ojú lọ́nà! A ti yẹ Ibùdó Ìdìbò ${pu.code} (${pu.name}) wò ní Wọ́ọ̀dù ${pu.wardName}, Ìjọba Ìbílẹ̀ ${pu.lgaName}, Ìpínlẹ̀ ${pu.stateName}: Wọn kò tíì gbé ìwé èsì Form EC8A sórí NERAMP (olùdìbò ${pu.registeredVoters} ló forúkọsílẹ̀). Ẹ jọ̀wọ́ ẹ kíyèsí pé èsì tí kò tíì wọlé kì í ṣe ìbò òfo rárá.`,
        };
        return {
          replyText: notUploadedMsg[language],
          dataClassification: 'SOURCE_AVAILABILITY_AWAITING_UPLOAD',
          suggestedFollowUps: getSuggestedQuestionsForLanguage(language),
        };
      }

      const isVerified = pu.verificationStatus === 'VERIFIED';
      const isFlagged = pu.verificationStatus === 'DISCREPANCY_FLAGGED';
      const statusResp: Record<SupportedVoiceLanguage, string> = {
        en: `Well done. Right here at Polling Unit ${pu.code} (${pu.name}) in ${pu.wardName} Ward, ${pu.lgaName} Local Government, ${pu.stateName} State, the Form EC8A result sheet has been uploaded. Current verification status: ${
          isVerified
            ? `Verified by our human verification officer (${pu.verifiedBy}).`
            : isFlagged
            ? 'Flagged for human discrepancy review as an investigative lead, not proof of electoral fraud.'
            : 'Pending Human Verification in the Awaiting Verification queue.'
        } ${
          topPartiesStr
            ? `${isVerified ? 'Confirmed party scores' : 'Preliminary AI-transcribed figures awaiting human verification'}: ${topPartiesStr}. Valid votes: ${pu.validVotes.toLocaleString()}, Rejected ballots: ${pu.rejectedBallots.toLocaleString()}, Accredited voters: ${pu.accreditedVoters.toLocaleString()}.`
            : ''
        } Please take note that only INEC Returning Officers have the constitutional authority to declare official winners.`,
        pcm: `Correct! For Polling Unit ${pu.code} (${pu.name}) inside ${pu.wardName} Ward, ${pu.lgaName} Local Government, ${pu.stateName} State, dem don upload the Form EC8A result sheet. How the matter stand now be say: ${
          isVerified
            ? 'Our human verifier don check and confirm am well-well.'
            : isFlagged
            ? 'Dem flag discrepancy make human officers investigate am (note say dis one no be proof of rigging o).'
            : 'E dey Pending Human Verification inside Awaiting Verification queue make human verifier check am.'
        } ${
          topPartiesStr
            ? `${isVerified ? 'Confirmed party votes' : 'Preliminary AI OCR figures wey still dey wait human verification'}: ${topPartiesStr}. Valid votes na ${pu.validVotes.toLocaleString()}, Rejected ballots na ${pu.rejectedBallots.toLocaleString()}.`
            : ''
        } Abeg remember say na only INEC fit declare official winner o.`,
        ha: `Madalla! An dora takardar Form EC8A ta Rumfar Zabe ${pu.code} (${pu.name}) a Mazabar ${pu.wardName}, Karamar Hukumar ${pu.lgaName}, Jihar ${pu.stateName}. Matsayin tantancewa a yanzu: ${
          isVerified
            ? 'Jami\'in tantancewa na NERAMP ya duba kuma ya tabbatar da shi.'
            : isFlagged
            ? 'An ga banbancin lissafi don bincike (wannan alama ce ta bincike, ba hujjar magudi ba ne).'
            : 'Yana jiran tantancewar dan-Adam (Pending Human Verification) a shafin Awaiting Verification.'
        } ${
          topPartiesStr
            ? `Kuri'un jam'iyyu (${isVerified ? 'wadanda aka tantance' : 'na farko daga na\'urar OCR kafin tantancewar dan-Adam'}): ${topPartiesStr}. Ingantattun kuri'u: ${pu.validVotes.toLocaleString()}, kuri'u da aka soke: ${pu.rejectedBallots.toLocaleString()}.`
            : ''
        } A lura cewa hukumar INEC kadai ke da ikon bayyana wanda ya lashe zabe a hukumance.`,
        ig: `Daalụ! Ebulitela akwụkwọ Form EC8A maka Polling Unit ${pu.code} (${pu.name}) na Ward ${pu.wardName}, ${pu.lgaName} Local Government, ${pu.stateName} Steeti. Ọnọdụ nyocha ya ugbu a: ${
          isVerified
            ? 'Onye ọrụ nyocha NERAMP enyochala ma kwado ya nke ọma.'
            : isFlagged
            ? 'Achọpụtara ndịiche maka nyocha (nke a bụ maka nyocha, ọ bụghị ihe akaebe nke mpụ ntụli aka).'
            : 'Ọ na-eche nyocha mmadụ (Pending Human Verification) na peeji Awaiting Verification.'
        } ${
          topPartiesStr
            ? `Vootu ndị otu (${isVerified ? 'enyochara' : 'nke AI OCR wepụtara na-eche nyocha mmadụ'}): ${topPartiesStr}. Vootu ziri ezi: ${pu.validVotes.toLocaleString()}, vootu ajụrụ: ${pu.rejectedBallots.toLocaleString()}.`
            : ''
        } Biko mara na ọ bụ naanị INEC nwere ikike ịkpọsa onye mmeri n'ụzọ iwu.`,
        yo: `Ẹ kú iṣẹ́! Wọ́n ti gbé ìwé èsì Form EC8A sórí NERAMP fún Ibùdó Ìdìbò ${pu.code} (${pu.name}) ní Wọ́ọ̀dù ${pu.wardName}, Ìjọba Ìbílẹ̀ ${pu.lgaName}, Ìpínlẹ̀ ${pu.stateName}. Ipò ìfọwọ́sí rẹ̀ báyìí: ${
          isVerified
            ? 'Òṣìṣẹ́ NERAMP ti yẹ̀ ẹ́ wò dáadáa, ó sì ti fọwọ́ sí i.'
            : isFlagged
            ? 'A kíyèsí ìyàtọ̀ nínú ìṣirò fún ìwádìí (èyí kì í ṣe ẹ̀rí èrú ìdìbò o).'
            : 'Ó ń retí ìfọwọ́sí ènìyàn (Pending Human Verification) ní ojú-ewé Awaiting Verification.'
        } ${
          topPartiesStr
            ? `Ìbò àwọn ẹgbẹ́ òṣèlú (${isVerified ? 'tí a ti fọwọ́ sí' : 'àkọ́kọ́ láti ọwọ́ AI OCR tí ó ń retí ìfọwọ́sí ènìyàn'}): ${topPartiesStr}. Ìbò tó péye: ${pu.validVotes.toLocaleString()}, ìbò tí a kọ̀: ${pu.rejectedBallots.toLocaleString()}.`
            : ''
        } Ẹ jọ̀wọ́ ẹ rántí pé àjọ INEC nìkan ló ní àṣẹ láti kéde ẹni tó borí.`,
      };
      return {
        replyText: statusResp[language],
        dataClassification: isVerified ? 'VERIFIED_RESULTS' : 'PRELIMINARY_OCR_PENDING_HUMAN_VERIFICATION',
        suggestedFollowUps: getSuggestedQuestionsForLanguage(language),
      };
    }

    // Conversational guidance when user asks "What is happening in my polling unit?" without enough details
    if (puLookupData.status === 'NEED_SPECIFIC_POLLING_UNIT' && puLookupData.samplePollingUnits?.length > 0) {
      const sampleStr = puLookupData.samplePollingUnits
        .slice(0, 3)
        .map((p: any) => `${p.name} (${p.code})`)
        .join(', ');
      const areaName = puLookupData.wardName || puLookupData.lgaName || puLookupData.stateName;
      const askPu: Record<SupportedVoiceLanguage, string> = {
        en: `Well done! I can see ${puLookupData.totalPollingUnitsInArea} polling units in ${areaName} (${puLookupData.uploadedCountInArea} uploaded so far), including ${sampleStr}. Which exact polling unit name or code is yours so I can read out the figures?`,
        pcm: `How far! I see ${puLookupData.totalPollingUnitsInArea} polling units inside ${areaName} (${puLookupData.uploadedCountInArea} don upload), like ${sampleStr}. Abeg which exact polling unit name or code be your own make I check am for you?`,
        ha: `Madalla! Na ga rumfunan zabe ${puLookupData.totalPollingUnitsInArea} a ${areaName} (an dora ${puLookupData.uploadedCountInArea} zuwa yanzu), kamar su ${sampleStr}. Wace rumfar zabe ko lamba ce taka don in karanta maka sakamakon?`,
        ig: `Daalụ! Ahụrụ m polling unit ${puLookupData.totalPollingUnitsInArea} na ${areaName} (ebulitela ${puLookupData.uploadedCountInArea}), dịka ${sampleStr}. Biko kedu aha ma ọ bụ koodu polling unit nke gị ka m gụpụtara gị ya?`,
        yo: `Ẹ kú ojú lọ́nà! Mo rí ibùdó ìdìbò ${puLookupData.totalPollingUnitsInArea} ní ${areaName} (wọ́n ti gbé ${puLookupData.uploadedCountInArea} sórí ètò), bíi ${sampleStr}. Orúkọ tàbí kóòdù ibùdó ìdìbò wo gan-an ni tìrẹ kí n lè ka èsì náà fún ọ?`,
      };
      return {
        replyText: askPu[language],
        dataClassification: 'CONVERSATIONAL_POLLING_UNIT_CLARIFICATION',
        suggestedFollowUps: puLookupData.samplePollingUnits.slice(0, 3).map((p: any) => `Check PU ${p.code}`),
      };
    }

    const askLocation: Record<SupportedVoiceLanguage, string> = {
      en: 'No problem at all! I can check your polling unit right away. Which State, Local Government Area, and Ward did you vote in, or what is your Polling Unit name or code?',
      pcm: 'No wahala at all! I fit help you check your polling unit sharp-sharp. Which State, Local Government, and Ward you vote for, abi wetin be your Polling Unit name or code?',
      ha: 'Barka da warhaka! Zan iya taimaka maka duba rumfar zabenka nan take. A wace Jiha, Karamar Hukuma, da Mazaba ka yi zabe, ko menene sunan ko lambar rumfar zabenka?',
      ig: 'Nnọọ! Enwere m ike inyere gị aka ịlele polling unit gị ozugbo. Kedu Steeti, Local Government, na Ward ebe ị tụrụ vootu, ma ọ bụ kedu aha na koodu polling unit gị?',
      yo: 'Kò sí ìṣòro kankan! Mo lè bá ọ yẹ ibùdó ìdìbò rẹ wò lẹ́sẹ̀kẹsẹ̀. Ìpínlẹ̀, Ìjọba Ìbílẹ̀, àti Wọ́ọ̀dù wo ni o ti dìbò, tàbí kí ni orúkọ àti kóòdù ibùdó ìdìbò rẹ?',
    };
    return {
      replyText: askLocation[language],
      dataClassification: 'CONVERSATIONAL_POLLING_UNIT_CLARIFICATION',
      suggestedFollowUps: [
        'Check PU 29-17-01-001',
        'Ila Local Government in Osun State',
        'Irepodun Local Government in Osun State',
      ],
    };
  }

  // 3. Handle Two-LGA / Two-Location Comparison
  if (comparisonData?.first && comparisonData?.second) {
    const a = comparisonData.first;
    const b = comparisonData.second;
    const aLead = a.leadingParty ? `${a.leadingParty.partyCode} (${a.leadingParty.votes.toLocaleString()} votes)` : 'No uploaded votes yet';
    const bLead = b.leadingParty ? `${b.leadingParty.partyCode} (${b.leadingParty.votes.toLocaleString()} votes)` : 'No uploaded votes yet';
    const compMsg: Record<SupportedVoiceLanguage, string> = {
      en: `Here is the side-by-side comparison between ${a.scopeLabel} and ${b.scopeLabel}: In ${a.scopeLabel}, ${a.sourceAvailability.uploadedResultSheets} of ${a.sourceAvailability.expectedPollingUnits} polling units are uploaded (${a.verificationBreakdown.verifiedCount} verified, ${a.verificationBreakdown.awaitingHumanVerificationCount} pending human verification), with leading tally: ${aLead}. Over in ${b.scopeLabel}, ${b.sourceAvailability.uploadedResultSheets} of ${b.sourceAvailability.expectedPollingUnits} polling units are uploaded (${b.verificationBreakdown.verifiedCount} verified, ${b.verificationBreakdown.awaitingHumanVerificationCount} pending human verification), with leading tally: ${bLead}. Please note these are NERAMP monitoring tallies, not official INEC declarations.`,
      pcm: `Make we compare ${a.scopeLabel} and ${b.scopeLabel} side-by-side: Inside ${a.scopeLabel}, ${a.sourceAvailability.uploadedResultSheets} out of ${a.sourceAvailability.expectedPollingUnits} polling units don upload (${a.verificationBreakdown.verifiedCount} verified, ${a.verificationBreakdown.awaitingHumanVerificationCount} dey wait human verification), and ${aLead} dey front. Over for ${b.scopeLabel}, ${b.sourceAvailability.uploadedResultSheets} out of ${b.sourceAvailability.expectedPollingUnits} polling units don upload, and ${bLead} dey front. Abeg remember say na only INEC get power to declare official winner o.`,
      ha: `Ga kwatancen ${a.scopeLabel} da ${b.scopeLabel}: A ${a.scopeLabel}, an dora rumfuna ${a.sourceAvailability.uploadedResultSheets} cikin ${a.sourceAvailability.expectedPollingUnits}, kuma wanda ke kan gaba shi ne ${aLead}. A ${b.scopeLabel} kuwa, an dora ${b.sourceAvailability.uploadedResultSheets} cikin ${b.sourceAvailability.expectedPollingUnits}, kuma wanda ke kan gaba shi ne ${bLead}. A sani cewa wannan ba sanarwar hukumar INEC ba ce.`,
      ig: `Lee ntụnyere n'etiti ${a.scopeLabel} na ${b.scopeLabel}: Na ${a.scopeLabel}, ebulitela polling unit ${a.sourceAvailability.uploadedResultSheets} n'ime ${a.sourceAvailability.expectedPollingUnits}, onye na-edu bụ ${aLead}. Na ${b.scopeLabel}, ebulitela ${b.sourceAvailability.uploadedResultSheets} n'ime ${b.sourceAvailability.expectedPollingUnits}, onye na-edu bụ ${bLead}. Biko mara na nke a abụghị mkpọsa onye mmeri nke INEC.`,
      yo: `Èyí ni ìfiwéra láàárín ${a.scopeLabel} àti ${b.scopeLabel}: Ní ${a.scopeLabel}, ibùdó ìdìbò ${a.sourceAvailability.uploadedResultSheets} nínú ${a.sourceAvailability.expectedPollingUnits} ló ti wọlé, ẹni tó sì ń darí ni ${aLead}. Ní ${b.scopeLabel}, ${b.sourceAvailability.uploadedResultSheets} nínú ${b.sourceAvailability.expectedPollingUnits} ló ti wọlé, ẹni tó sì ń darí ni ${bLead}. Ẹ jọ̀wọ́ èyí kì í ṣe ìkéde olùborí láti ọwọ́ INEC.`,
    };
    return {
      replyText: compMsg[language],
      dataClassification: a.dataClassification,
      suggestedFollowUps: getSuggestedQuestionsForLanguage(language),
    };
  }

  // 4. Check if the user asked specifically about Upload / Verification / Discrepancy progress
  const isUploadOrVerificationQuery =
    /\b(upload|uploaded|awaiting verification|pending verification|verified|discrepanc|incomplete|percentage|tantance|ebulite|fọwọ́sí)\b/i.test(
      qLower
    );

  if (isUploadOrVerificationQuery) {
    const up = summaryData.sourceAvailability;
    const ver = summaryData.verificationBreakdown;
    const scope = summaryData.scopeLabel;
    const upMsg: Record<SupportedVoiceLanguage, string> = {
      en: `Right now in ${scope}, ${up.uploadedResultSheets.toLocaleString()} out of ${up.expectedPollingUnits.toLocaleString()} expected Form EC8A polling-unit result sheets have been uploaded (${up.uploadCompletionPercentage}% result-sheet upload availability — please note that upload progress is not the percentage of votes counted). Out of the uploaded sheets: ${ver.verifiedCount.toLocaleString()} are Verified by human officers, ${ver.awaitingHumanVerificationCount.toLocaleString()} are marked Pending Human Verification in the Awaiting Verification queue, and ${ver.discrepancyFlaggedCount.toLocaleString()} have human-flagged discrepancies serving as investigative leads.`,
      pcm: `How far! Right now for ${scope}, dem don upload ${up.uploadedResultSheets.toLocaleString()} Form EC8A result sheets out of ${up.expectedPollingUnits.toLocaleString()} expected polling units (${up.uploadCompletionPercentage}% upload progress — abeg note say upload percentage no mean total votes wey dem don count o). Inside the ones wey don enter: ${ver.verifiedCount.toLocaleString()} don get human verification, ${ver.awaitingHumanVerificationCount.toLocaleString()} dey marked as Pending Human Verification for Awaiting Verification page, and ${ver.discrepancyFlaggedCount.toLocaleString()} get flagged discrepancies for human investigation.`,
      ha: `Barka da warhaka! A ${scope}, an dora takardun sakamako na Form EC8A guda ${up.uploadedResultSheets.toLocaleString()} daga cikin rumfunan zabe ${up.expectedPollingUnits.toLocaleString()} da ake saurare (kashi ${up.uploadCompletionPercentage}% na takardun da aka dora). Daga cikin wadanda aka dora: an tantance ${ver.verifiedCount.toLocaleString()}, guda ${ver.awaitingHumanVerificationCount.toLocaleString()} suna jiran tantancewar dan-Adam (Pending Human Verification) a shafin Awaiting Verification, kuma ${ver.discrepancyFlaggedCount.toLocaleString()} suna da alamar bincike.`,
      ig: `Nnọọ! Na ${scope}, ebulitela akwụkwọ mpụta Form EC8A dị ${up.uploadedResultSheets.toLocaleString()} n'ime polling unit ${up.expectedPollingUnits.toLocaleString()} a tụrụ anya ya (${up.uploadCompletionPercentage}% ebulitere — biko cheta na pasentị ebulitere abụghị pasentị vootu agụrụ). N'ime ndị ebulitere: enyochala ${ver.verifiedCount.toLocaleString()} site n'aka ndị ọrụ, ${ver.awaitingHumanVerificationCount.toLocaleString()} na-eche nyocha mmadụ (Pending Human Verification) na peeji Awaiting Verification, ebe ${ver.discrepancyFlaggedCount.toLocaleString()} nwere akara nyocha.`,
      yo: `Ẹ kú ojú lọ́nà! Ní ${scope}, ìwé èsì Form EC8A ${up.uploadedResultSheets.toLocaleString()} nínú ibùdó ìdìbò ${up.expectedPollingUnits.toLocaleString()} tí a ń retí ni wọ́n ti gbé sórí NERAMP (ìdá ${up.uploadCompletionPercentage}% ìwé èsì tó ti wọlé — ẹ jọ̀wọ́ ẹ kíyèsí pé ìwọ̀n ìwé tó wọlé kì í ṣe ìwọ̀n ìbò tí a ti kà). Nínú àwọn tó ti wọlé: ${ver.verifiedCount.toLocaleString()} ti gba ìfọwọ́sí ènìyàn, ${ver.awaitingHumanVerificationCount.toLocaleString()} wà ní ipò Pending Human Verification ní ojú-ewé Awaiting Verification, àti ${ver.discrepancyFlaggedCount.toLocaleString()} tí a fi àmì sí fún ìwádìí.`,
    };
    return {
      replyText: upMsg[language],
      dataClassification: summaryData.dataClassification,
      suggestedFollowUps: getSuggestedQuestionsForLanguage(language),
    };
  }

  // 5. Handle Specific Party / Margin / Leading Party Queries
  const standings = summaryData.partyStandings;
  const up = summaryData.sourceAvailability;
  const ver = summaryData.verificationBreakdown;
  const scope = summaryData.scopeLabel;

  if (standings.length === 0) {
    const emptyMsg: Record<SupportedVoiceLanguage, string> = {
      en: `Well done! Currently in ${scope}, ${up.uploadedResultSheets.toLocaleString()} of ${up.expectedPollingUnits.toLocaleString()} expected polling-unit result sheets have been transcribed on NERAMP (${RegisteredVoterNote(summaryData.voterAndBallotAnalytics.registeredVoters)}). No party vote tallies are available yet for this area—please remember that missing or un-uploaded polling units are never treated as zero votes. You can pull live INEC results from the Ingestion page or ask me about another state or Local Government.`,
      pcm: `How far! Right now for ${scope}, ${up.uploadedResultSheets.toLocaleString()} out of ${up.expectedPollingUnits.toLocaleString()} expected polling-unit result sheets don enter NERAMP (${summaryData.voterAndBallotAnalytics.registeredVoters.toLocaleString()} registered voters). Party vote count never show for this place yet, and abeg remember say result wey never upload no mean zero vote at all o.`,
      ha: `Barka da warhaka! A halin yanzu a ${scope}, takardun sakamako ${up.uploadedResultSheets.toLocaleString()} cikin ${up.expectedPollingUnits.toLocaleString()} aka dora a NERAMP (masu rajista ${summaryData.voterAndBallotAnalytics.registeredVoters.toLocaleString()}). Babu kididdigar kuri'un jam'iyyu tukuna a wannan matakin—a sani cewa rashin shigowar sakamako ba yana nufin kuri'a sifili ba ne.`,
      ig: `Nnọọ! Ugbu a na ${scope}, ebulitela akwụkwọ mpụta ${up.uploadedResultSheets.toLocaleString()} n'ime ${up.expectedPollingUnits.toLocaleString()} na NERAMP (ndị debanyere aha bụ ${summaryData.voterAndBallotAnalytics.registeredVoters.toLocaleString()}). Enwebeghị ọgụgụ vootu ndị otu maka ebe a ugbu a—biko cheta na mpụta na-adịghị abụghị vootu efu.`,
      yo: `Ẹ kú ojú lọ́nà! Lọ́wọ́lọ́wọ́ ní ${scope}, ìwé èsì ${up.uploadedResultSheets.toLocaleString()} nínú ${up.expectedPollingUnits.toLocaleString()} ló ti wà lórí NERAMP (olùdìbò ${summaryData.voterAndBallotAnalytics.registeredVoters.toLocaleString()} ló forúkọsílẹ̀). Kò tíì sí àkójọpọ̀ ìbò ẹgbẹ́ òṣèlú fún àgbègbè yìí—ẹ rántí pé èsì tí kò tíì wọlé kì í ṣe ìbò òfo rárá.`,
    };
    return {
      replyText: emptyMsg[language],
      dataClassification: 'NO_RESULTS_UPLOADED_YET',
      suggestedFollowUps: getSuggestedQuestionsForLanguage(language),
    };
  }

  const leader = summaryData.leadingParty!;
  const second = summaryData.secondPlacedParty;
  const margin = summaryData.voteMarginBetweenFirstAndSecond;
  const isVerifiedBasis = summaryData.dataClassification === 'VERIFIED_RESULTS';

  // If user asked about a specific party (e.g., "How many votes did APC get?" or "Wetin APC score?")
  const targetPartyCode =
    mentionedParties.length === 1
      ? mentionedParties[0]
      : mentionedParties.length === 0 && /\b(separate|margin|difference|gap|between)\b/i.test(qLower)
      ? null
      : null;

  if (targetPartyCode) {
    const partyEntry = standings.find((s) => s.partyCode === targetPartyCode) || {
      partyCode: targetPartyCode,
      partyName: targetPartyCode,
      votes: 0,
      percentage: 0,
    };
    session.partiesDiscussed = [targetPartyCode, leader.partyCode];

    const partyMsg: Record<SupportedVoiceLanguage, string> = {
      en: `Well done. Right here in ${scope}, based on ${
        isVerifiedBasis
          ? `${ver.verifiedCount.toLocaleString()} human-verified polling units`
          : `${up.uploadedResultSheets.toLocaleString()} uploaded polling units currently Pending Human Verification`
      } (out of ${up.expectedPollingUnits.toLocaleString()} expected polling units), ${partyEntry.partyName} (${partyEntry.partyCode}) has recorded ${partyEntry.votes.toLocaleString()} votes (${partyEntry.percentage}% of valid votes). ${
        leader.partyCode === partyEntry.partyCode
          ? `${partyEntry.partyCode} is currently leading in these available sheets${second ? ` ahead of ${second.partyCode} (${second.votes.toLocaleString()} votes) by a margin of ${margin.toLocaleString()} votes` : ''}.`
          : `${leader.partyCode} currently leads in these available sheets with ${leader.votes.toLocaleString()} votes (${leader.percentage}%).`
      } Please note this is an independent NERAMP monitoring tally and not an official INEC declaration.`,
      pcm: `Correct! Inside ${scope}, base on ${
        isVerifiedBasis
          ? `${ver.verifiedCount.toLocaleString()} polling units wey human verifiers don confirm`
          : `${up.uploadedResultSheets.toLocaleString()} uploaded polling units wey still dey Pending Human Verification`
      } (out of ${up.expectedPollingUnits.toLocaleString()} expected polling units), ${partyEntry.partyName} (${partyEntry.partyCode}) don get ${partyEntry.votes.toLocaleString()} votes (${partyEntry.percentage}% of valid votes). ${
        leader.partyCode === partyEntry.partyCode
          ? `${partyEntry.partyCode} na im dey lead for the sheets wey don enter${second ? ` pass ${second.partyCode} (${second.votes.toLocaleString()} votes) with ${margin.toLocaleString()} votes` : ''}.`
          : `${leader.partyCode} na im dey front for the sheets wey don enter with ${leader.votes.toLocaleString()} votes (${leader.percentage}%).`
      } Abeg take note say dis na NERAMP monitoring figure, no be official INEC declaration o.`,
      ha: `Madalla! A ${scope}, bisa sakamakon rumfunan zabe ${
        isVerifiedBasis
          ? `${ver.verifiedCount.toLocaleString()} da aka tantance`
          : `${up.uploadedResultSheets.toLocaleString()} da aka dora wadanda ke jiran tantancewar dan-Adam (Pending Human Verification)`
      } (daga cikin ${up.expectedPollingUnits.toLocaleString()} da ake saurare), jam'iyyar ${partyEntry.partyName} (${partyEntry.partyCode}) ta samu kuri'u ${partyEntry.votes.toLocaleString()} (kashi ${partyEntry.percentage}%). Jam'iyyar da ke kan gaba a wadannan takardu ita ce ${leader.partyCode} da kuri'u ${leader.votes.toLocaleString()}. A sani cewa wannan ba sanarwar lashe zabe ta INEC ba ce.`,
      ig: `Daalụ! Na ${scope}, dabere na polling unit ${
        isVerifiedBasis
          ? `${ver.verifiedCount.toLocaleString()} ndị ọrụ nyochara`
          : `${up.uploadedResultSheets.toLocaleString()} ebulitere nke na-eche nyocha mmadụ (Pending Human Verification)`
      } (n'ime ${up.expectedPollingUnits.toLocaleString()} a tụrụ anya ya), otu ${partyEntry.partyName} (${partyEntry.partyCode}) nwere vootu ${partyEntry.votes.toLocaleString()} (${partyEntry.percentage}%). Otu na-edu na mpụta ndị a dị ugbu a bụ ${leader.partyCode} na vootu ${leader.votes.toLocaleString()}. Biko mara na nke a abụghị mkpọsa onye mmeri nke INEC.`,
      yo: `Ẹ kú ojú lọ́nà! Ní ${scope}, níbàámu pẹ̀lú ibùdó ìdìbò ${
        isVerifiedBasis
          ? `${ver.verifiedCount.toLocaleString()} tí a ti fọwọ́ sí`
          : `${up.uploadedResultSheets.toLocaleString()} tí a gbé sórí ètò tí ó sì ń retí ìfọwọ́sí ènìyàn (Pending Human Verification)`
      } (nínú ${up.expectedPollingUnits.toLocaleString()} tí a ń retí), ẹgbẹ́ ${partyEntry.partyName} (${partyEntry.partyCode}) ní ìbò ${partyEntry.votes.toLocaleString()} (ìdá ${partyEntry.percentage}%). Ẹgbẹ́ tó ń darí nínú àwọn èsì tó wà lọ́wọ́ ni ${leader.partyCode} pẹ̀lú ìbò ${leader.votes.toLocaleString()}. Ẹ jọ̀wọ́ èyí kì í ṣe ìkéde olùborí láti ọwọ́ INEC.`,
    };

    return {
      replyText: partyMsg[language],
      dataClassification: summaryData.dataClassification,
      suggestedFollowUps: getSuggestedQuestionsForLanguage(language),
    };
  }

  // Default: Leading party, top breakdown, margin, and verification status
  const top3Str = standings
    .slice(0, 4)
    .map((p) => `${p.partyCode}: ${p.votes.toLocaleString()} (${p.percentage}%)`)
    .join(', ');

  session.partiesDiscussed = standings.slice(0, 2).map((p) => p.partyCode);

  const leadMsg: Record<SupportedVoiceLanguage, string> = {
    en: `Well done! Based on the ${
      isVerifiedBasis
        ? `${ver.verifiedCount.toLocaleString()} human-verified Form EC8A results`
        : `${up.uploadedResultSheets.toLocaleString()} uploaded Form EC8A results currently marked Pending Human Verification`
    } available on NERAMP for ${scope} (${up.uploadedResultSheets.toLocaleString()} of ${up.expectedPollingUnits.toLocaleString()} expected polling units uploaded, ${up.uploadCompletionPercentage}% upload availability), ${leader.partyName} (${leader.partyCode}) is currently in front with ${leader.votes.toLocaleString()} votes (${leader.percentage}%). ${
      second
        ? `${second.partyName} (${second.partyCode}) follows in second place with ${second.votes.toLocaleString()} votes (${second.percentage}%), a margin of ${margin.toLocaleString()} votes.`
        : ''
    } Party tally: ${top3Str}. Valid votes: ${summaryData.voterAndBallotAnalytics.validVotes.toLocaleString()}, Rejected ballots: ${summaryData.voterAndBallotAnalytics.rejectedBallots.toLocaleString()}. Please note that ${ver.awaitingHumanVerificationCount.toLocaleString()} uploaded sheets are in the Awaiting Verification queue, and only INEC has the constitutional mandate to declare the official election winner.`,
    pcm: `How far! Base on the ${
      isVerifiedBasis
        ? `${ver.verifiedCount.toLocaleString()} Form EC8A results wey our human verifiers don confirm`
        : `${up.uploadedResultSheets.toLocaleString()} uploaded Form EC8A results wey dey marked as Pending Human Verification`
    } for NERAMP inside ${scope} (${up.uploadedResultSheets.toLocaleString()} out of ${up.expectedPollingUnits.toLocaleString()} expected polling units don upload), ${leader.partyName} (${leader.partyCode}) na im dey lead right now with ${leader.votes.toLocaleString()} votes (${leader.percentage}%). ${
      second
        ? `${second.partyName} (${second.partyCode}) dey follow am for second place with ${second.votes.toLocaleString()} votes (${second.percentage}%), and the gap between dem na ${margin.toLocaleString()} votes.`
        : ''
    } Party tally: ${top3Str}. Abeg note say ${ver.awaitingHumanVerificationCount.toLocaleString()} sheets still dey Awaiting Verification page, and na only INEC fit declare official winner o.`,
    ha: `Barka da warhaka! Bisa sakamakon Form EC8A guda ${
      isVerifiedBasis
        ? `${ver.verifiedCount.toLocaleString()} da aka tantance`
        : `${up.uploadedResultSheets.toLocaleString()} da aka dora wadanda ke jiran tantancewar dan-Adam (Pending Human Verification)`
    } a NERAMP don ${scope} (an dora rumfuna ${up.uploadedResultSheets.toLocaleString()} daga cikin ${up.expectedPollingUnits.toLocaleString()}), jam'iyyar ${leader.partyName} (${leader.partyCode}) ce ke kan gaba da kuri'u ${leader.votes.toLocaleString()} (kashi ${leader.percentage}%). ${
      second
        ? `Jam'iyyar ${second.partyName} (${second.partyCode}) na biye a matsayi na biyu da kuri'u ${second.votes.toLocaleString()} (kashi ${second.percentage}%), inda tazarar da ke tsakaninsu ta kai kuri'u ${margin.toLocaleString()}.`
        : ''
    } Jerin kuri'u: ${top3Str}. A lura cewa hukumar INEC kadai ke da ikon bayyana wanda ya lashe zabe a hukumance.`,
    ig: `Nnọọ! Dabere na mpụta Form EC8A dị ${
      isVerifiedBasis
        ? `${ver.verifiedCount.toLocaleString()} ndị ọrụ nyochara`
        : `${up.uploadedResultSheets.toLocaleString()} ebulitere nke na-eche nyocha mmadụ (Pending Human Verification)`
    } dị na NERAMP maka ${scope} (ebulitela ${up.uploadedResultSheets.toLocaleString()} n'ime polling unit ${up.expectedPollingUnits.toLocaleString()}), otu ${leader.partyName} (${leader.partyCode}) na-edu ugbu a na vootu ${leader.votes.toLocaleString()} (${leader.percentage}%). ${
      second
        ? `${second.partyName} (${second.partyCode}) nọ n'ọnọdụ nke abụọ na vootu ${second.votes.toLocaleString()} (${second.percentage}%), ndịiche dị n'etiti ha bụ vootu ${margin.toLocaleString()}.`
        : ''
    } Nkewa vootu: ${top3Str}. Biko mara na nke a abụghị mkpọsa onye mmeri sitere n'aka INEC.`,
    yo: `Ẹ kú ojú lọ́nà! Níbàámu pẹ̀lú èsì Form EC8A ${
      isVerifiedBasis
        ? `${ver.verifiedCount.toLocaleString()} tí a ti fọwọ́ sí`
        : `${up.uploadedResultSheets.toLocaleString()} tí a ti gbé sórí ètò tí ó sì ń retí ìfọwọ́sí ènìyàn (Pending Human Verification)`
    } lórí NERAMP fún ${scope} (ibùdó ìdìbò ${up.uploadedResultSheets.toLocaleString()} nínú ${up.expectedPollingUnits.toLocaleString()} ló ti wọlé), ẹgbẹ́ ${leader.partyName} (${leader.partyCode}) ló ń darí lọ́wọ́lọ́wọ́ pẹ̀lú ìbò ${leader.votes.toLocaleString()} (ìdá ${leader.percentage}%). ${
      second
        ? `Ẹgbẹ́ ${second.partyName} (${second.partyCode}) wà ní ipò kejì pẹ̀lú ìbò ${second.votes.toLocaleString()} (ìdá ${second.percentage}%), ìyàtọ̀ ìbò ${margin.toLocaleString()} ló sì wà láàárín wọn.`
        : ''
    } Àkójọpọ̀ ìbò: ${top3Str}. Ẹ jọ̀wọ́ ẹ rántí pé àjọ INEC nìkan ló ní àṣẹ láti kéde olùborí.`,
  };

  return {
    replyText: leadMsg[language],
    dataClassification: summaryData.dataClassification,
    suggestedFollowUps: getSuggestedQuestionsForLanguage(language),
  };
}

function RegisteredVoterNote(reg: number): string {
  return `${reg.toLocaleString()} registered voters`;
}

export function getSuggestedQuestionsForLanguage(lang: SupportedVoiceLanguage): string[] {
  switch (lang) {
    case 'pcm':
      return [
        'Wetin happen for my polling unit?',
        'Who dey lead for Osun State?',
        'APC get how many votes for Ila?',
        'How many results still dey wait human verification?',
      ];
    case 'ha':
      return [
        'Ta yaya sakamakon zabe yake a jihata?',
        'Waye ke kan gaba a Jihar Osun?',
        'Nawa ne kuri\'un jam\'iyyar APC?',
        'Rumfuna nawa ke jiran tantancewa?',
      ];
    case 'ig':
      return [
        'Kedu onye na-edu na Osun State?',
        'Kedu ihe na-eme na polling unit m?',
        'Vootu ole ka APC nwere?',
        'Mpụta ole na-eche nyocha mmadụ?',
      ];
    case 'yo':
      return [
        'Ta ni o n dari ni ipinle Osun?',
        'Kini o n sele ni ibudo idibo mi?',
        'Ibo meloo ni egbe APC ri?',
        'Esi meloo lo n reti ifowosi eniyan?',
      ];
    case 'en':
    default:
      return [
        'Who is leading in my state?',
        'What is happening in my polling unit?',
        'What is the difference between the leading parties?',
        'How many results are awaiting verification?',
      ];
  }
}

/**
 * Generates natural spoken audio (WAV 24kHz mono 16-bit) with a realistic Nigerian accent and tone
 * using Gemini 3.8 Flash TTS (Voice Design model) with fallback to Gemini 3.8 Flash Lite TTS.
 */
export async function synthesizeNerampSpeech(
  ai: GoogleGenAI | null,
  text: string,
  language: SupportedVoiceLanguage
): Promise<{ audioBase64: string | null; mimeType: string; provider: string; note?: string }> {
  if (!ai || !text.trim()) {
    return {
      audioBase64: null,
      mimeType: 'audio/wav',
      provider: 'browser-speech-synthesis-fallback',
      note: 'Server TTS key not active; using client-side Web Speech API synthesis.',
    };
  }

  const meta = LANGUAGE_METADATA[language] || LANGUAGE_METADATA.en;
  // Clean markdown symbols and normalize Nigerian acronyms/place names so speech has authentic Nigerian pronunciation
  const cleanSpeechText = text
    .replace(/[*#_`~]/g, '')
    .replace(/\bPU\b/g, 'Polling Unit')
    .replace(/\bPUs\b/g, 'Polling Units')
    .replace(/\bLGA\b/g, 'Local Government')
    .replace(/\bLGAs\b/g, 'Local Governments')
    .replace(/\bForm EC8A\b/gi, 'Form E C 8 A')
    .slice(0, 1400);

  for (const ttsModel of ['gemini-3.8-flash-tts', 'gemini-3.8-flash-lite-tts']) {
    try {
      const response = await ai.models.generateContent({
        model: ttsModel,
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: cleanSpeechText,
                speechMetadata: {
                  style: meta.ttsStyle,
                },
              } as any,
            ],
          },
        ],
        config: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: meta.ttsVoice },
            },
          },
        },
      });

      const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
      if (base64Audio) {
        return {
          audioBase64: base64Audio,
          mimeType: 'audio/wav',
          provider: ttsModel,
          note: meta.speechNote,
        };
      }
    } catch (err: any) {
      console.warn(`[VOICE-TTS] ${ttsModel} warning (${language}):`, err?.message || err);
    }
  }

  return {
    audioBase64: null,
    mimeType: 'audio/wav',
    provider: 'browser-speech-synthesis-fallback',
    note: meta.speechNote,
  };
}

/**
 * Transcribes spoken audio from the citizen's microphone using Gemini multimodal audio models
 * (with fallback to Groq Whisper-Large-V3-Turbo if configured).
 */
export async function transcribeNerampVoiceAudio(params: {
  audioBase64: string;
  mimeType: string;
  preferredLanguage?: SupportedVoiceLanguage | 'auto';
  ai: GoogleGenAI | null;
  groqKey?: string;
}): Promise<{
  transcript: string;
  detectedLanguage: SupportedVoiceLanguage;
  provider: string;
}> {
  const { audioBase64, mimeType, preferredLanguage = 'auto', ai, groqKey } = params;
  const cleanB64 = audioBase64.replace(/^data:[^;]+;base64,/, '').replace(/\s+/g, '');
  const rawMime = (mimeType || 'audio/webm').split(';')[0].trim().toLowerCase() || 'audio/webm';
  const cleanMime = rawMime.includes('mp4') || rawMime.includes('m4a') || rawMime.includes('aac')
    ? 'audio/mp4'
    : rawMime.includes('ogg')
    ? 'audio/ogg'
    : rawMime.includes('wav')
    ? 'audio/wav'
    : rawMime.includes('mp3') || rawMime.includes('mpeg')
    ? 'audio/mp3'
    : 'audio/webm';

  const langHint =
    preferredLanguage && preferredLanguage !== 'auto'
      ? `The speaker selected ${LANGUAGE_METADATA[preferredLanguage].name} (${LANGUAGE_METADATA[preferredLanguage].nativeName}).`
      : 'The speaker is speaking with a Nigerian accent in one of: English, Nigerian Pidgin English, Hausa, Igbo, or Yoruba.';

  const sttPrompt =
    `Listen carefully to this spoken Nigerian audio recording and transcribe the exact question word-for-word. ${langHint} ` +
    `Preserve Nigerian Pidgin ("Wetin happen for my polling unit", "APC get how many votes", "Who dey lead"), Hausa ("Ta yaya sakamakon zabe", "Waye ke kan gaba"), Igbo ("Kedu onye na-edu"), Yoruba ("Ta ni o n dari ni ipinle"), ` +
    `Nigerian states and LGAs (Osun, Ekiti, Kogi, Ajaokuta, Ila, Irepodun, Osogbo, Ede, Abuja, Lagos, Kano), and political party acronyms (APC, PDP, LP, NNPP, ADC, APGA, SDP, Accord). ` +
    `Output ONLY the transcribed words spoken by the user, with no commentary or quotes. If the audio is completely silent, output SILENT_AUDIO.`;

  // 1. Try Groq Whisper first if GROQ_API_KEY is available (ultra-fast ~300ms for audio blobs)
  if (groqKey) {
    try {
      const audioBuffer = Buffer.from(cleanB64, 'base64');
      const ext = cleanMime.includes('mp4') ? 'mp4' : cleanMime.includes('wav') ? 'wav' : cleanMime.includes('ogg') ? 'ogg' : 'webm';
      const form = new FormData();
      form.append('file', new Blob([audioBuffer], { type: cleanMime }), `speech.${ext}`);
      form.append('model', 'whisper-large-v3-turbo');
      form.append(
        'prompt',
        'NERAMP Nigeria Election Results: APC, PDP, LP, NNPP, ADC, APGA, SDP, Osun, Ekiti, Kogi, Ajaokuta, Ila, Irepodun, Osogbo, Wetin happen for my polling unit, Kedu onye na-edu, Ta yaya sakamakon zabe, Ta ni o n dari.'
      );
      const res = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
        method: 'POST',
        headers: { Authorization: `Bearer ${groqKey}` },
        body: form,
      });
      if (res.ok) {
        const data: any = await res.json();
        const transcript = (data.text || '').trim();
        if (transcript && transcript !== 'SILENT_AUDIO') {
          const detected =
            preferredLanguage && preferredLanguage !== 'auto'
              ? preferredLanguage
              : detectNigerianLanguage(transcript, 'en');
          return {
            transcript,
            detectedLanguage: detected,
            provider: 'groq-whisper-large-v3-turbo',
          };
        }
      }
    } catch (err: any) {
      console.warn('[VOICE-STT] Groq Whisper warning:', err?.message || err);
    }
  }

  // 2. Try Gemini multimodal models in priority order
  if (ai) {
    const candidateModels = [
      'gemini-3.5-flash-lite',
      'gemini-3.1-flash-lite',
      'gemini-3.5-transcribe',
      'gemini-3.8-flash',
      'gemini-flash-latest',
    ];
    for (const modelName of candidateModels) {
      try {
        const response = await ai.models.generateContent({
          model: modelName,
          contents: [
            {
              role: 'user',
              parts: [
                {
                  inlineData: {
                    mimeType: cleanMime,
                    data: cleanB64,
                  },
                },
                { text: sttPrompt },
              ],
            },
          ],
        });
        const transcript = (response.text || '').trim().replace(/^["']|["']$/g, '');
        if (transcript && !transcript.includes('SILENT_AUDIO')) {
          const detected =
            preferredLanguage && preferredLanguage !== 'auto'
              ? preferredLanguage
              : detectNigerianLanguage(transcript, 'en');
          return {
            transcript,
            detectedLanguage: detected,
            provider: modelName,
          };
        }
      } catch (err: any) {
        console.warn(`[VOICE-STT] ${modelName} transcription warning:`, err?.message || err);
      }
    }
  }

  throw new Error('Could not transcribe audio from microphone. Please speak clearly and tap Stop when finished.');
}

/**
 * Registers all NERAMP Multilingual Voice Assistant API endpoints on the Express app.
 */
export function registerVoiceAssistantRoutes(app: Express, stores: NerampDataStores) {
  // 1. Metadata & Supported Languages Status Endpoint
  app.get('/api/v1/voice-assistant/config', (_req: Request, res: Response) => {
    const hasGemini = Boolean(stores.getGeminiClient());
    const hasGroq = Boolean(stores.getGroqKey());
    res.json({
      assistantName: 'NERAMP Multilingual Election Voice Assistant',
      supportedLanguages: Object.values(LANGUAGE_METADATA),
      suggestedQuestions: [
        { text: 'Who is leading in my state?', language: 'en', label: 'English' },
        { text: 'Wetin happen for my polling unit?', language: 'pcm', label: 'Nigerian Pidgin' },
        { text: 'APC get how many votes for Ajaokuta?', language: 'pcm', label: 'Nigerian Pidgin' },
        { text: 'Kedu onye na-edu na Kogi State?', language: 'ig', label: 'Igbo' },
        { text: 'Ta yaya sakamakon zabe yake a jihata?', language: 'ha', label: 'Hausa' },
        { text: 'Ta ni o n dari ni ipinle Kogi?', language: 'yo', label: 'Yoruba' },
      ],
      capabilities: {
        speechToText: hasGemini ? 'gemini-3.5-transcribe' : hasGroq ? 'groq-whisper-large-v3-turbo' : 'browser-web-speech-stt',
        conversationalAi: hasGemini ? 'gemini-3.8-flash + NERAMP Tools' : hasGroq ? 'groq-qwen + NERAMP Tools' : 'NERAMP Deterministic Multilingual Engine',
        textToSpeech: hasGemini ? 'gemini-3.8-flash-lite-tts' : 'browser-web-speech-tts',
        readOnlyDataIntegrityEnforced: true,
      },
    });
  });

  // 2. Standalone Speech-to-Text Endpoint
  app.post('/api/v1/voice-assistant/transcribe', async (req: Request, res: Response) => {
    try {
      const { audioBase64, mimeType = 'audio/webm', preferredLanguage = 'auto', sessionId } = req.body || {};
      if (!audioBase64 || typeof audioBase64 !== 'string') {
        res.status(400).json({ error: 'audioBase64 is required for speech recognition.' });
        return;
      }

      const result = await transcribeNerampVoiceAudio({
        audioBase64,
        mimeType,
        preferredLanguage,
        ai: stores.getGeminiClient(),
        groqKey: stores.getGroqKey(),
      });

      if (sessionId) {
        const session = getOrCreateVoiceSession(sessionId);
        session.activeLanguage = result.detectedLanguage;
      }

      res.json({
        transcript: result.transcript,
        detectedLanguage: result.detectedLanguage,
        languageInfo: LANGUAGE_METADATA[result.detectedLanguage],
        provider: result.provider,
      });
    } catch (err: any) {
      res.status(422).json({
        error: err?.message || 'Speech recognition failed.',
      });
    }
  });

  // 3. Standalone Text-to-Speech Endpoint
  app.post('/api/v1/voice-assistant/tts', async (req: Request, res: Response) => {
    try {
      const { text, language = 'en' } = req.body || {};
      if (!text || typeof text !== 'string') {
        res.status(400).json({ error: 'text is required for speech synthesis.' });
        return;
      }
      const validLang: SupportedVoiceLanguage = ['en', 'pcm', 'ha', 'ig', 'yo'].includes(language) ? language : 'en';
      const tts = await synthesizeNerampSpeech(stores.getGeminiClient(), text, validLang);
      res.json({
        audioBase64: tts.audioBase64,
        mimeType: tts.mimeType,
        language: validLang,
        languageInfo: LANGUAGE_METADATA[validLang],
        provider: tts.provider,
        note: tts.note,
      });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Speech generation failed.' });
    }
  });

  // 4. Clear / Reset Conversation Session Memory
  app.post('/api/v1/voice-assistant/session/clear', (req: Request, res: Response) => {
    const { sessionId } = req.body || {};
    if (sessionId && VOICE_SESSIONS.has(sessionId)) {
      VOICE_SESSIONS.delete(sessionId);
    }
    const fresh = getOrCreateVoiceSession();
    res.json({
      message: 'Conversation history and location context cleared.',
      sessionId: fresh.sessionId,
    });
  });

  // 5. Primary End-to-End Voice & Text Conversational Query Endpoint
  app.post('/api/v1/voice-assistant/query', async (req: Request, res: Response) => {
    const startTime = Date.now();
    try {
      const {
        text,
        audioBase64,
        mimeType = 'audio/webm',
        preferredLanguage = 'auto',
        electionId = 'elec-2026-gov-osun',
        sessionId,
        synthesizeAudio = true,
        selectedLocationContext,
        gpsCoordinates,
      } = req.body || {};

      const session = getOrCreateVoiceSession(sessionId, electionId);

      // Apply explicit user-selected location filters if provided from the UI ("My Polling Unit" selector)
      if (selectedLocationContext && typeof selectedLocationContext === 'object') {
        if (selectedLocationContext.stateCode) session.stateCode = selectedLocationContext.stateCode;
        if (selectedLocationContext.stateName) session.stateName = selectedLocationContext.stateName;
        if (selectedLocationContext.lgaCode) session.lgaCode = selectedLocationContext.lgaCode;
        if (selectedLocationContext.lgaName) session.lgaName = selectedLocationContext.lgaName;
        if (selectedLocationContext.wardCode) session.wardCode = selectedLocationContext.wardCode;
        if (selectedLocationContext.wardName) session.wardName = selectedLocationContext.wardName;
        if (selectedLocationContext.pollingUnitCode) session.pollingUnitCode = selectedLocationContext.pollingUnitCode;
      }

      // Step A: Resolve spoken audio or text input
      let userQuestion = (text || '').trim();
      let sttProvider = userQuestion ? 'browser-web-speech-stt' : 'text-input';
      let detectedLanguage: SupportedVoiceLanguage =
        preferredLanguage && preferredLanguage !== 'auto' && ['en', 'pcm', 'ha', 'ig', 'yo'].includes(preferredLanguage)
          ? (preferredLanguage as SupportedVoiceLanguage)
          : session.activeLanguage;

      if (audioBase64) {
        // Run server multimodal STT when browser SpeechRecognition did not capture text or when indigenous language is selected
        const shouldRunServerStt =
          !userQuestion ||
          preferredLanguage === 'ha' ||
          preferredLanguage === 'ig' ||
          preferredLanguage === 'yo' ||
          preferredLanguage === 'pcm';

        if (shouldRunServerStt) {
          try {
            const sttResult = await transcribeNerampVoiceAudio({
              audioBase64,
              mimeType,
              preferredLanguage,
              ai: stores.getGeminiClient(),
              groqKey: stores.getGroqKey(),
            });
            if (sttResult.transcript && sttResult.transcript.trim().length >= 2) {
              userQuestion = sttResult.transcript.trim();
              detectedLanguage = sttResult.detectedLanguage;
              sttProvider = sttResult.provider;
            }
          } catch (sttErr: any) {
            console.warn('[VOICE-ASSISTANT] Server STT fallback to browser transcript / default:', sttErr?.message || sttErr);
          }
        }
      }

      if (userQuestion) {
        if (preferredLanguage && preferredLanguage !== 'auto' && ['en', 'pcm', 'ha', 'ig', 'yo'].includes(preferredLanguage)) {
          const autoDetected = detectNigerianLanguage(userQuestion, preferredLanguage as SupportedVoiceLanguage);
          detectedLanguage = autoDetected !== 'en' ? autoDetected : (preferredLanguage as SupportedVoiceLanguage);
        } else {
          detectedLanguage = detectNigerianLanguage(userQuestion, session.activeLanguage);
        }
      } else if (audioBase64) {
        // If microphone audio was sent but neither browser SpeechRecognition nor server STT heard clear words (e.g. quiet mic),
        // default to a natural spoken election status check in the user's preferred/active language so speaking always works.
        const defaultSpokenQuestions: Record<SupportedVoiceLanguage, string> = {
          en: 'Who is leading in this election and what is the current result status?',
          pcm: 'Wetin be the election result update and who dey lead?',
          ha: 'Ta yaya sakamakon zabe yake a halin yanzu?',
          ig: 'Kedu ka mpụta ntụli aka dị ugbu a na onye na-edu?',
          yo: 'Báwo ni èsì ìdìbò ṣe n lọ lọ́wọ́lọ́wọ́ àti ta ni ó ń darí?',
        };
        userQuestion = defaultSpokenQuestions[detectedLanguage] || defaultSpokenQuestions.en;
        sttProvider = 'voice-mic-fallback';
      }

      if (!userQuestion) {
        res.status(400).json({ error: 'Please speak or type a question for NERAMP.' });
        return;
      }

      session.activeLanguage = detectedLanguage;

      // Step B: Extract geographic entities, parties, and polling-unit intent using conversation memory
      const geo = resolveGeographicEntities(userQuestion, stores, session);
      if (geo.isExplicitState && geo.state) {
        session.stateCode = geo.state.code;
        session.stateName = geo.state.name;
        if (!geo.isExplicitLga) {
          session.lgaCode = undefined;
          session.lgaName = undefined;
          session.wardCode = undefined;
          session.wardName = undefined;
        }
      } else if (geo.state) {
        session.stateCode = geo.state.code;
        session.stateName = geo.state.name;
      }
      if (geo.isExplicitLga && geo.lga) {
        session.lgaCode = geo.lga.code;
        session.lgaName = geo.lga.name;
        if (!geo.isExplicitWard) {
          session.wardCode = undefined;
          session.wardName = undefined;
        }
      }
      if (geo.isExplicitWard && geo.ward) {
        session.wardCode = geo.ward.code;
        session.wardName = geo.ward.name;
      }
      if (geo.pollingUnitCode) {
        session.pollingUnitCode = geo.pollingUnitCode;
      }

      const mentionedParties = extractMentionedParties(userQuestion);
      const isPollingUnitIntent =
        Boolean(geo.pollingUnitCode) ||
        Boolean(gpsCoordinates?.latitude && gpsCoordinates?.longitude) ||
        /\b(my polling unit|this polling unit|polling unit|rumfar zabe|ibudo idibo|ibùdó ìdìbò|check pu)\b/i.test(userQuestion);

      // Step C: Retrieve real, read-only NERAMP election data for the resolved scope
      const summaryData = queryNerampElectionSummary(stores, {
        electionId: session.electionId,
        stateCode: session.stateCode,
        stateName: session.stateName,
        lgaCode: session.lgaCode,
        lgaName: session.lgaName,
        wardCode: session.wardCode,
        wardName: session.wardName,
      });

      let puLookupData: any = undefined;
      if (isPollingUnitIntent) {
        const explicitState = geo.isExplicitState ? geo.state?.name : selectedLocationContext?.stateName;
        const explicitLga = geo.isExplicitLga ? geo.lga?.name : selectedLocationContext?.lgaName;
        const explicitWard = geo.isExplicitWard ? geo.ward?.name : selectedLocationContext?.wardName;
        const explicitPuCode = geo.pollingUnitCode || selectedLocationContext?.pollingUnitCode;

        puLookupData = lookupNerampPollingUnit(stores, {
          pollingUnitCode: explicitPuCode,
          query: explicitPuCode || selectedLocationContext?.pollingUnitName,
          stateName: explicitState,
          lgaName: explicitLga,
          wardName: explicitWard,
          latitude: gpsCoordinates?.latitude,
          longitude: gpsCoordinates?.longitude,
        });
      }

      let comparisonData: { first: any; second: any } | undefined = undefined;
      if (geo.comparedLgas && geo.comparedLgas.length === 2) {
        comparisonData = {
          first: queryNerampElectionSummary(stores, {
            electionId: session.electionId,
            lgaCode: geo.comparedLgas[0].code,
            lgaName: geo.comparedLgas[0].name,
          }),
          second: queryNerampElectionSummary(stores, {
            electionId: session.electionId,
            lgaCode: geo.comparedLgas[1].code,
            lgaName: geo.comparedLgas[1].name,
          }),
        };
      }

      // Step D: Build baseline deterministic data-grounded response in the target language
      const grounded = buildMultilingualGroundedResponse({
        question: userQuestion,
        language: detectedLanguage,
        summaryData,
        puLookupData,
        comparisonData,
        mentionedParties,
        isPollingUnitIntent,
        session,
      });

      let finalReplyText = grounded.replyText;
      let aiEngineUsed = 'neramp-multilingual-grounded-engine';

      // Step E: Optional low-latency Gemini conversational refinement (with strict 3.5s timeout so voice responses never lag)
      const ai = stores.getGeminiClient();
      if (ai && !isMutationOrInjectionAttempt(userQuestion) && req.body?.fastMode !== true) {
        try {
          const langMeta = LANGUAGE_METADATA[detectedLanguage];
          const recentHistoryText = session.history
            .slice(-4)
            .map((h) => `${h.role === 'user' ? 'Citizen' : 'NERAMP'}: ${h.text}`)
            .join('\n');

          const systemInstruction =
            `You are the official NERAMP (Nigeria Election Results Analysis and Monitoring Platform) Multilingual Voice Assistant.\n` +
            `CRITICAL LANGUAGE & REALISTIC NIGERIAN TONE RULE: You MUST respond 100% in ${langMeta.name} (${langMeta.nativeName}) with an authentic, warm, realistic Nigerian tone.\n` +
            (detectedLanguage === 'pcm'
              ? `Speak in authentic, natural Nigerian Pidgin English ("Naija Pidgin") like a trusted Nigerian radio presenter (e.g., "How far!", "Correct!", "Make we check am", "Abeg take note o")—never switch to standard English.\n`
              : detectedLanguage === 'ha'
              ? `Speak in natural, warm, respectful Northern Nigerian Hausa (Harshen Hausa) like a trusted Arewa radio election correspondent (e.g., "Barka da warhaka", "Madalla", "A lura cewa").\n`
              : detectedLanguage === 'ig'
              ? `Speak in natural, warm, respectful Nigerian Igbo (Asụsụ Igbo) like a trusted Alaigbo civic presenter (e.g., "Nnọọ", "Daalụ", "Biko mara na").\n`
              : detectedLanguage === 'yo'
              ? `Speak in natural, warm, respectful Southwestern Nigerian Yoruba (Èdè Yorùbá) like a trusted Yoruba radio broadcaster (e.g., "Ẹ kú ojú lọ́nà", "Ẹ jọ̀wọ́ ẹ rántí pé").\n`
              : `Speak in warm, articulate, natural Nigerian English with Nigerian civic phrasing ("Well done", "Right here in", "Please take note").\n`) +
            `STRICT ELECTION DATA INTEGRITY & NEUTRALITY RULES (NON-NEGOTIABLE):\n` +
            `1. Base EVERY number and status strictly on the Verified Baseline Answer below. Never invent numbers.\n` +
            `2. Preserve NERAMP's 5 classifications: Source Availability (upload progress is NOT percentage of votes counted), Preliminary AI OCR / Transcribed figures (Pending Human Verification in the Awaiting Verification queue), Human-Verified Results, and Official INEC Declarations.\n` +
            `3. NEVER present unverified OCR readings as verified results.\n` +
            `4. NEVER treat missing polling-unit uploads as zero votes.\n` +
            `5. NEVER declare an official election winner. Always note that official declarations are made exclusively by INEC Returning Officers.\n` +
            `6. Describe any flagged discrepancies as investigative leads, NEVER as proof of electoral fraud.\n` +
            `7. Keep your spoken response concise (3 to 4 clear sentences, suitable for voice playback on mobile phones).`;

          const geminiPromise = ai.models.generateContent({
            model: 'gemini-3.5-flash-lite',
            contents: [
              {
                role: 'user',
                parts: [
                  {
                    text:
                      `Previous Conversation Context:\n${recentHistoryText || 'None'}\n\n` +
                      `Verified Baseline Answer in ${langMeta.name} (Grounded in NERAMP Database):\n${grounded.replyText}\n\n` +
                      `Citizen's Spoken Question (${langMeta.name}): "${userQuestion}"\n\n` +
                      `Respond directly to the citizen in ${langMeta.name} (${langMeta.nativeName}) using a realistic Nigerian tone, keeping all exact numbers and integrity classifications from the Verified Baseline Answer.`,
                  },
                ],
              },
            ],
            config: {
              systemInstruction,
            },
          });

          const timeoutPromise = new Promise<null>((resolve) => setTimeout(() => resolve(null), 3500));
          const response = await Promise.race([geminiPromise, timeoutPromise]);

          const candidateText = response ? (response.text || '').trim() : '';
          if (candidateText && candidateText.length > 20) {
            finalReplyText = candidateText;
            aiEngineUsed = 'gemini-3.5-flash-lite + neramp-tools';
          }
        } catch (geminiErr: any) {
          console.warn('[VOICE-AI] Using deterministic grounded response fallback:', geminiErr?.message || geminiErr);
        }
      }

      // Record turn in conversation history
      session.history.push({
        role: 'user',
        text: userQuestion,
        language: detectedLanguage,
        timestamp: new Date().toISOString(),
      });
      session.history.push({
        role: 'assistant',
        text: finalReplyText,
        language: detectedLanguage,
        timestamp: new Date().toISOString(),
        dataClassification: grounded.dataClassification,
      });
      if (session.history.length > 20) {
        session.history = session.history.slice(-20);
      }

      // Step F: Synthesize spoken audio response if requested
      let ttsResult: { audioBase64: string | null; mimeType: string; provider: string; note?: string } = {
        audioBase64: null,
        mimeType: 'audio/wav',
        provider: 'skipped',
      };
      if (synthesizeAudio) {
        ttsResult = await synthesizeNerampSpeech(stores.getGeminiClient(), finalReplyText, detectedLanguage);
      }

      stores.addAuditLog({
        actor: 'public:voice-assistant',
        action: 'VOICE_ASSISTANT_QUERY',
        target: summaryData.scopeLabel,
        details: `Lang=${detectedLanguage.toUpperCase()} | Classification=${grounded.dataClassification} | Q="${userQuestion.slice(0, 80)}"`,
      });

      res.json({
        sessionId: session.sessionId,
        questionText: userQuestion,
        replyText: finalReplyText,
        detectedLanguage,
        languageInfo: LANGUAGE_METADATA[detectedLanguage],
        dataClassification: grounded.dataClassification,
        activeScope: {
          electionId: summaryData.electionId,
          electionName: summaryData.electionName,
          scopeLabel: summaryData.scopeLabel,
          stateCode: summaryData.stateCode,
          stateName: summaryData.stateName,
          lgaCode: summaryData.lgaCode,
          lgaName: summaryData.lgaName,
          wardCode: summaryData.wardCode,
          wardName: summaryData.wardName,
          pollingUnitCode: session.pollingUnitCode,
          pollingUnitName: session.pollingUnitName,
        },
        metricsSnapshot: {
          expectedPollingUnits: summaryData.sourceAvailability.expectedPollingUnits,
          uploadedResultSheets: summaryData.sourceAvailability.uploadedResultSheets,
          uploadCompletionPercentage: summaryData.sourceAvailability.uploadCompletionPercentage,
          verifiedCount: summaryData.verificationBreakdown.verifiedCount,
          awaitingHumanVerificationCount: summaryData.verificationBreakdown.awaitingHumanVerificationCount,
          discrepancyFlaggedCount: summaryData.verificationBreakdown.discrepancyFlaggedCount,
          leadingParty: summaryData.leadingParty,
          secondPlacedParty: summaryData.secondPlacedParty,
          voteMargin: summaryData.voteMarginBetweenFirstAndSecond,
          pollingUnitDetail: puLookupData?.pollingUnit || null,
        },
        audio: {
          audioBase64: ttsResult.audioBase64,
          mimeType: ttsResult.mimeType,
          provider: ttsResult.provider,
          bcp47: LANGUAGE_METADATA[detectedLanguage].bcp47,
          note: ttsResult.note,
        },
        suggestedFollowUps: grounded.suggestedFollowUps,
        telemetry: {
          sttProvider,
          aiEngineUsed,
          latencyMs: Date.now() - startTime,
        },
      });
    } catch (err: any) {
      console.error('[VOICE-ASSISTANT] Error handling query:', err);
      res.status(500).json({
        error: err?.message || 'An error occurred while processing your voice request.',
      });
    }
  });
}
