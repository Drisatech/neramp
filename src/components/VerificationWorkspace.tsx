import React, { useState } from 'react';
import {
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  Save,
  ShieldCheck,
  History,
  FileText,
  Clock,
  Layers,
  Info,
  Check,
  User,
  Activity,
  CheckCircle,
  Plus,
  Trash2,
  Pencil,
  RotateCcw,
  Calculator,
  X,
  Sparkles,
} from 'lucide-react';
import { ResultSheet } from '../types';
import { reviewVerificationRecord, correctTranscription, updateBallotStatistics } from '../services/api';
import { SourceDocumentViewer } from './SourceDocumentViewer';
import { getPartyInfo, OFFICIAL_INEC_PARTIES } from '../constants/parties';
import { useAuth } from '../context/AuthContext';

interface Props {
  resultSheet: ResultSheet;
  pollingUnitCode: string;
  onUpdate?: () => void;
}

export const VerificationWorkspace: React.FC<Props> = ({ resultSheet, pollingUnitCode, onUpdate }) => {
  const { user } = useAuth();
  const [validVotes, setValidVotes] = useState(resultSheet.transcription.validVotes);
  const [rejectedVotes, setRejectedVotes] = useState(resultSheet.transcription.rejectedVotes);
  const [totalVotesCast, setTotalVotesCast] = useState(resultSheet.transcription.totalVotesCast);
  const [partyVotes, setPartyVotes] = useState<Record<string, number>>({ ...resultSheet.transcription.partyVotes });
  const [correctionReason, setCorrectionReason] = useState('');
  const [notes, setNotes] = useState(resultSheet.verifierNotes || '');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [activeWorkspaceTab, setActiveWorkspaceTab] = useState<'transcribe' | 'history' | 'audit' | 'ballotStats'>('transcribe');

  // Party Management States
  const [editingPartyKey, setEditingPartyKey] = useState<string | null>(null);
  const [selectedReplacementParty, setSelectedReplacementParty] = useState('');
  const [showAddPartyModal, setShowAddPartyModal] = useState(false);
  const [newPartyCode, setNewPartyCode] = useState('');
  const [newPartyVotes, setNewPartyVotes] = useState(0);

  // Form EC8A Section A Ballot Statistics States
  const [ballotStats, setBallotStats] = useState({
    registeredVoters: resultSheet.ballotStatistics?.registeredVoters ?? 0,
    accreditedVoters: resultSheet.ballotStatistics?.accreditedVoters ?? 0,
    ballotsIssued: resultSheet.ballotStatistics?.ballotsIssued ?? 0,
    unusedBallots: resultSheet.ballotStatistics?.unusedBallots ?? 0,
    spoiledBallots: resultSheet.ballotStatistics?.spoiledBallots ?? 0,
    rejectedVotes: resultSheet.ballotStatistics?.rejectedVotes ?? resultSheet.transcription.rejectedVotes ?? 0,
    validVotes: resultSheet.ballotStatistics?.validVotes ?? resultSheet.transcription.validVotes ?? 0,
    totalVotesCast: resultSheet.ballotStatistics?.totalVotesCast ?? resultSheet.transcription.totalVotesCast ?? 0,
    totalUsedBallots: resultSheet.ballotStatistics?.totalUsedBallots ?? 0,
    serialNumber: resultSheet.ballotStatistics?.serialNumber ?? '',
    presidingOfficerName: resultSheet.ballotStatistics?.presidingOfficerName ?? '',
    electionDateOnForm: resultSheet.ballotStatistics?.electionDateOnForm ?? '',
  });
  const [ballotStatsReason, setBallotStatsReason] = useState('');

  React.useEffect(() => {
    setValidVotes(resultSheet.transcription.validVotes);
    setRejectedVotes(resultSheet.transcription.rejectedVotes);
    setTotalVotesCast(resultSheet.transcription.totalVotesCast);
    setPartyVotes({ ...resultSheet.transcription.partyVotes });
    setNotes(resultSheet.verifierNotes || '');

    setBallotStats({
      registeredVoters: resultSheet.ballotStatistics?.registeredVoters ?? 0,
      accreditedVoters: resultSheet.ballotStatistics?.accreditedVoters ?? 0,
      ballotsIssued: resultSheet.ballotStatistics?.ballotsIssued ?? 0,
      unusedBallots: resultSheet.ballotStatistics?.unusedBallots ?? 0,
      spoiledBallots: resultSheet.ballotStatistics?.spoiledBallots ?? 0,
      rejectedVotes: resultSheet.ballotStatistics?.rejectedVotes ?? resultSheet.transcription.rejectedVotes ?? 0,
      validVotes: resultSheet.ballotStatistics?.validVotes ?? resultSheet.transcription.validVotes ?? 0,
      totalVotesCast: resultSheet.ballotStatistics?.totalVotesCast ?? resultSheet.transcription.totalVotesCast ?? 0,
      totalUsedBallots: resultSheet.ballotStatistics?.totalUsedBallots ?? 0,
      serialNumber: resultSheet.ballotStatistics?.serialNumber ?? '',
      presidingOfficerName: resultSheet.ballotStatistics?.presidingOfficerName ?? '',
      electionDateOnForm: resultSheet.ballotStatistics?.electionDateOnForm ?? '',
    });
  }, [resultSheet]);

  // Real-time arithmetic check
  const calculatedCast = Number(validVotes) + Number(rejectedVotes);
  const arithmeticMatches = calculatedCast === Number(totalVotesCast);

  const handlePartyVoteChange = (party: string, val: number) => {
    const updated = { ...partyVotes, [party]: Math.max(0, val) };
    setPartyVotes(updated);
    const sumValid = Object.values(updated).reduce((acc, v) => acc + v, 0);
    setValidVotes(sumValid);
    setBallotStats((prev) => ({
      ...prev,
      validVotes: sumValid,
      totalVotesCast: sumValid + prev.rejectedVotes,
      totalUsedBallots: prev.spoiledBallots + prev.rejectedVotes + sumValid,
    }));
  };

  const handleRenameParty = (oldParty: string, newParty: string) => {
    const cleanNew = newParty.trim().toUpperCase();
    if (!cleanNew || cleanNew === oldParty) {
      setEditingPartyKey(null);
      return;
    }
    if (partyVotes[cleanNew] !== undefined && cleanNew !== oldParty) {
      setStatusMessage({ type: 'error', text: `Party ${cleanNew} is already present in this result sheet.` });
      return;
    }
    const currentVotes = partyVotes[oldParty] ?? 0;
    const updated: Record<string, number> = {};
    for (const [k, v] of Object.entries(partyVotes)) {
      if (k === oldParty) {
        updated[cleanNew] = currentVotes;
      } else {
        updated[k] = v;
      }
    }
    setPartyVotes(updated);
    setEditingPartyKey(null);
    setSelectedReplacementParty('');
    setStatusMessage({
      type: 'success',
      text: `Party renamed from "${oldParty}" to "${cleanNew}". Remember to save your transcription.`,
    });
  };

  const handleRemoveParty = (partyToRemove: string) => {
    const updated = { ...partyVotes };
    delete updated[partyToRemove];
    setPartyVotes(updated);
    const sumValid = Object.values(updated).reduce((acc, v) => acc + v, 0);
    setValidVotes(sumValid);
    setBallotStats((prev) => ({
      ...prev,
      validVotes: sumValid,
      totalVotesCast: sumValid + prev.rejectedVotes,
      totalUsedBallots: prev.spoiledBallots + prev.rejectedVotes + sumValid,
    }));
    setStatusMessage({
      type: 'success',
      text: `Removed party "${partyToRemove}". Total valid votes recalculated to ${sumValid}.`,
    });
  };

  const handleAddNewParty = () => {
    const cleanCode = newPartyCode.trim().toUpperCase();
    if (!cleanCode) {
      setStatusMessage({ type: 'error', text: 'Please select or enter a valid party code.' });
      return;
    }
    if (partyVotes[cleanCode] !== undefined) {
      setStatusMessage({ type: 'error', text: `Party "${cleanCode}" is already in this breakdown.` });
      return;
    }
    const votes = Math.max(0, Number(newPartyVotes) || 0);
    const updated = { ...partyVotes, [cleanCode]: votes };
    setPartyVotes(updated);
    const sumValid = Object.values(updated).reduce((acc, v) => acc + v, 0);
    setValidVotes(sumValid);
    setBallotStats((prev) => ({
      ...prev,
      validVotes: sumValid,
      totalVotesCast: sumValid + prev.rejectedVotes,
      totalUsedBallots: prev.spoiledBallots + prev.rejectedVotes + sumValid,
    }));
    setShowAddPartyModal(false);
    setNewPartyCode('');
    setNewPartyVotes(0);
    setStatusMessage({
      type: 'success',
      text: `Added party "${cleanCode}" with ${votes.toLocaleString()} votes. Remember to save your transcription.`,
    });
  };

  const handleSaveCorrection = async () => {
    if (!correctionReason.trim()) {
      setStatusMessage({ type: 'error', text: 'Please specify the reason for this transcription correction.' });
      return;
    }
    try {
      setIsSubmitting(true);
      setStatusMessage(null);
      await correctTranscription(resultSheet.id, {
        validVotes,
        rejectedVotes,
        totalVotesCast,
        partyVotes,
        correctionReason,
        verifierName: user?.name,
        ballotStatistics: ballotStats,
      });
      setStatusMessage({ type: 'success', text: `Transcription v${resultSheet.version + 1} saved with immutable audit log.` });
      setCorrectionReason('');
      if (onUpdate) onUpdate();
    } catch (err: any) {
      setStatusMessage({ type: 'error', text: err.message || 'Failed to save transcription.' });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSaveBallotStats = async () => {
    try {
      setIsSubmitting(true);
      setStatusMessage(null);
      await updateBallotStatistics(resultSheet.id, {
        ballotStatistics: ballotStats,
        reason: ballotStatsReason || 'Form EC8A Section A Ballot Accounting verified and updated by verifier.',
        verifierName: user?.name,
      });
      setStatusMessage({
        type: 'success',
        text: `Form EC8A Section A Ballot Accounting v${resultSheet.version + 1} saved with immutable audit log.`,
      });
      setBallotStatsReason('');
      if (onUpdate) onUpdate();
    } catch (err: any) {
      setStatusMessage({ type: 'error', text: err.message || 'Failed to update ballot statistics.' });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleReviewDecision = async (decision: 'APPROVED' | 'DISCREPANCY_FLAGGED') => {
    try {
      setIsSubmitting(true);
      setStatusMessage(null);
      await reviewVerificationRecord(resultSheet.id, decision, notes, user?.name);
      setStatusMessage({
        type: 'success',
        text: decision === 'APPROVED' ? 'Result marked as Verified.' : 'Discrepancy flagged and logged for secondary review.',
      });
      if (onUpdate) onUpdate();
    } catch (err: any) {
      setStatusMessage({ type: 'error', text: err.message || 'Failed to submit review.' });
    } finally {
      setIsSubmitting(false);
    }
  };

  // Default version history if not already on object
  const versionHistory = resultSheet.versionHistory || [
    {
      versionNumber: 1,
      actor: 'SYSTEM_OCR',
      actionType: 'OCR_INGESTION',
      timestamp: resultSheet.uploadTimestamp,
      reason: 'Initial machine extraction from Form EC8A scan.',
    },
  ];

  // Default audit logs if not already on object
  const auditLogs = resultSheet.auditLogs || [
    {
      id: 'audit-01',
      actor: 'SYSTEM_OCR_PIPELINE',
      action: 'PROCESS_RESULT_SHEET',
      target: resultSheet.pollingUnitCode,
      details: `Form EC8A processed. SHA-256: ${resultSheet.fileHash.substring(0, 16)}...`,
      timestamp: resultSheet.retrievalTimestamp,
    },
  ];

  const requiresReview =
    resultSheet.requiresHumanReview ||
    resultSheet.ocrConfidence < 85 ||
    !resultSheet.arithmeticCheck?.passed;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Left Column: Source Document Viewer */}
      <div className="lg:col-span-6 space-y-4">
        <div className="flex items-center justify-between text-xs text-slate-500 font-semibold px-1">
          <span className="flex items-center gap-1.5 text-slate-800">
            <FileText className="w-4 h-4 text-emerald-800" />
            <span>PRIMARY SOURCE DOCUMENT (READ-ONLY)</span>
          </span>
          <span className="bg-slate-100 px-2 py-0.5 rounded text-[10px] font-mono">
            NEVER MODIFIED OR ALTERED
          </span>
        </div>
        <SourceDocumentViewer resultSheet={resultSheet} pollingUnitCode={pollingUnitCode} onRefreshOcr={onUpdate} />
      </div>

      {/* Right Column: Transcription & Verification Form */}
      <div className="lg:col-span-6 space-y-4">
        <div className="bg-white p-5 rounded-lg border border-slate-200 shadow-2xs space-y-4">
          {/* Header */}
          <div className="flex items-center justify-between border-b border-slate-200 pb-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wide">
                Human Verification & Transcription Workspace
              </h3>
              <p className="text-xs text-slate-500">
                Compare official Form EC8A figures against extracted OCR tallies. Machine OCR is never automatically verified.
              </p>
            </div>
            <div className="flex items-center gap-2">
              {resultSheet.isConfidential && (
                <div className="flex items-center gap-1 text-[11px] font-mono bg-rose-50 text-rose-800 px-2 py-1 rounded border border-rose-200 font-bold">
                  <span>CONFIDENTIAL / RESTRICTED</span>
                </div>
              )}
              <div className="flex items-center gap-1.5 text-xs font-mono bg-emerald-50 text-emerald-800 px-2 py-1 rounded border border-emerald-200">
                <ShieldCheck className="w-4 h-4 text-emerald-600" />
                <span>Accredited Verifier</span>
              </div>
            </div>
          </div>

          {/* Sub-Tabs for Workspace Context */}
          <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-md text-xs font-semibold">
            <button
              onClick={() => setActiveWorkspaceTab('transcribe')}
              className={`px-3 py-1.5 rounded transition-colors ${
                activeWorkspaceTab === 'transcribe'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Transcription Form
            </button>
            <button
              onClick={() => setActiveWorkspaceTab('ballotStats')}
              className={`px-3 py-1.5 rounded transition-colors flex items-center gap-1 ${
                activeWorkspaceTab === 'ballotStats'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>Ballot Statistics</span>
            </button>
            <button
              onClick={() => setActiveWorkspaceTab('history')}
              className={`px-3 py-1.5 rounded transition-colors flex items-center gap-1 ${
                activeWorkspaceTab === 'history'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <History className="w-3.5 h-3.5" />
              <span>Version History (v{resultSheet.version})</span>
            </button>
            <button
              onClick={() => setActiveWorkspaceTab('audit')}
              className={`px-3 py-1.5 rounded transition-colors flex items-center gap-1 ${
                activeWorkspaceTab === 'audit'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Activity className="w-3.5 h-3.5" />
              <span>Audit Trail</span>
            </button>
          </div>

          {/* Tab 1: Transcription Form */}
          {activeWorkspaceTab === 'transcribe' && (
            <div className="space-y-4">
              {/* Human Review Required Banner if flagged */}
              {requiresReview && (
                <div className="p-3 bg-amber-50 border border-amber-200 rounded-md text-xs text-amber-900 space-y-1">
                  <div className="flex items-center gap-2 font-bold">
                    <AlertTriangle className="w-4 h-4 text-amber-600" />
                    <span>Human Review Mandated for this Polling Unit</span>
                  </div>
                  <p className="text-[11px] text-amber-800">
                    {resultSheet.reviewReasons?.length
                      ? resultSheet.reviewReasons.join(' ')
                      : 'OCR confidence score is below threshold or arithmetic variance detected on Form EC8A.'}
                  </p>
                </div>
              )}

              {/* Arithmetic Consistency Banner */}
              <div
                className={`p-3 rounded-md border text-xs flex items-center justify-between ${
                  arithmeticMatches
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    : 'bg-rose-50 border-rose-200 text-rose-900'
                }`}
              >
                <div className="flex items-center gap-2">
                  {arithmeticMatches ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                  )}
                  <div>
                    <span className="font-bold">Ballot Arithmetic Rule: </span>
                    <span>
                      Valid ({validVotes}) + Rejected ({rejectedVotes}) = {calculatedCast}{' '}
                      {arithmeticMatches
                        ? '== Recorded Cast (' + totalVotesCast + ')'
                        : '!= Recorded Cast (' + totalVotesCast + ')'}
                    </span>
                  </div>
                </div>
                <span className="font-mono font-bold text-[11px] uppercase">
                  {arithmeticMatches ? 'Arithmetic Sound' : 'Discrepancy Detected'}
                </span>
              </div>

              {/* Candidate / Party Vote Fields */}
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
                  <div>
                    <h4 className="text-xs font-bold text-slate-800 uppercase flex items-center gap-1.5">
                      <span>Extracted Party Vote Breakdown</span>
                      <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-200 text-slate-700 font-semibold">
                        {Object.keys(partyVotes).length} Parties
                      </span>
                    </h4>
                    <p className="text-[10px] text-slate-400 font-mono mt-0.5">
                      Edit vote counts, reassign misspelled parties, or add/remove political parties
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setShowAddPartyModal(!showAddPartyModal);
                      setEditingPartyKey(null);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold shadow-2xs transition-colors cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Party</span>
                  </button>
                </div>

                {/* Inline Add Party Drawer */}
                {showAddPartyModal && (
                  <div className="mb-3 p-3 bg-emerald-50/90 border border-emerald-300 rounded-lg space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-emerald-900 flex items-center gap-1.5">
                        <Plus className="w-3.5 h-3.5 text-emerald-700" />
                        Add Missing Political Party to Polling Unit
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowAddPartyModal(false)}
                        className="text-slate-400 hover:text-slate-600 p-0.5 cursor-pointer"
                        title="Cancel"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 text-xs">
                      <div className="sm:col-span-7">
                        <label className="block text-[10px] font-semibold text-slate-600 mb-1">
                          Select Registered Party (or Type Custom Code)
                        </label>
                        <div className="flex gap-1.5">
                          <select
                            value={newPartyCode}
                            onChange={(e) => setNewPartyCode(e.target.value)}
                            className="flex-1 bg-white border border-slate-300 rounded px-2 py-1 text-xs text-slate-900 font-bold focus:ring-1 focus:ring-emerald-500"
                          >
                            <option value="">-- Choose Official Party --</option>
                            {OFFICIAL_INEC_PARTIES.map((p) => {
                              const alreadyHas = partyVotes[p.code] !== undefined;
                              return (
                                <option key={p.code} value={p.code} disabled={alreadyHas}>
                                  {p.code} — {p.name} {alreadyHas ? '(Already on form)' : ''}
                                </option>
                              );
                            })}
                          </select>
                          <input
                            type="text"
                            placeholder="Custom"
                            value={newPartyCode}
                            onChange={(e) => setNewPartyCode(e.target.value.toUpperCase())}
                            className="w-20 bg-white border border-slate-300 rounded px-2 py-1 text-xs font-mono font-bold uppercase"
                            title="Type custom party code if not listed"
                          />
                        </div>
                      </div>
                      <div className="sm:col-span-3">
                        <label className="block text-[10px] font-semibold text-slate-600 mb-1">
                          Votes Scored
                        </label>
                        <input
                          type="number"
                          min="0"
                          value={newPartyVotes}
                          onChange={(e) => setNewPartyVotes(parseInt(e.target.value, 10) || 0)}
                          className="w-full bg-white border border-slate-300 rounded px-2 py-1 text-xs font-mono font-bold"
                        />
                      </div>
                      <div className="sm:col-span-2 flex items-end">
                        <button
                          type="button"
                          onClick={handleAddNewParty}
                          className="w-full py-1 bg-emerald-800 hover:bg-emerald-900 text-white rounded text-xs font-bold transition-colors cursor-pointer"
                        >
                          Add Party
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                  {Object.entries(partyVotes).map(([party, votes]) => {
                    const partyInfo = getPartyInfo(party);
                    const isEditing = editingPartyKey === party;

                    return (
                      <div key={party} className="p-2.5 bg-slate-50 rounded-lg border border-slate-200 relative group">
                        {isEditing ? (
                          <div className="space-y-1.5">
                            <div className="text-[10px] font-bold text-emerald-800 uppercase flex items-center justify-between">
                              <span>Reassign / Fix Party</span>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingPartyKey(null);
                                  setSelectedReplacementParty('');
                                }}
                                className="text-slate-400 hover:text-slate-600"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                            <div className="flex items-center gap-1">
                              <select
                                value={selectedReplacementParty || party}
                                onChange={(e) => setSelectedReplacementParty(e.target.value)}
                                className="flex-1 bg-white border border-slate-300 rounded px-1.5 py-1 text-xs font-bold text-slate-900"
                              >
                                {OFFICIAL_INEC_PARTIES.map((p) => (
                                  <option key={p.code} value={p.code}>
                                    {p.code} ({p.name})
                                  </option>
                                ))}
                              </select>
                              <button
                                type="button"
                                onClick={() => handleRenameParty(party, selectedReplacementParty || party)}
                                className="p-1 bg-emerald-700 hover:bg-emerald-800 text-white rounded cursor-pointer"
                                title="Confirm Party Rename"
                              >
                                <Check className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        ) : (
                          <>
                            <div className="flex items-center justify-between mb-1.5 gap-1">
                              <div className="flex items-center gap-1.5 min-w-0">
                                {partyInfo?.logoUrl ? (
                                  <img
                                    src={partyInfo.logoUrl}
                                    alt={party}
                                    className="w-5 h-5 object-contain rounded bg-white p-0.5 border border-slate-200 shrink-0"
                                  />
                                ) : (
                                  <div
                                    className="w-5 h-5 rounded flex items-center justify-center font-bold text-[9px] text-white shrink-0"
                                    style={{ backgroundColor: partyInfo?.color || '#059669' }}
                                  >
                                    {party.substring(0, 3)}
                                  </div>
                                )}
                                <span className="font-black text-slate-900 text-xs font-mono truncate" title={partyInfo?.name || party}>
                                  {party}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingPartyKey(party);
                                    setSelectedReplacementParty(party);
                                  }}
                                  className="text-slate-400 hover:text-emerald-700 p-0.5 rounded transition-colors cursor-pointer"
                                  title="Edit party code or reassign if misspelled by AI OCR"
                                >
                                  <Pencil className="w-3 h-3" />
                                </button>
                              </div>
                              <div className="flex items-center gap-1 shrink-0">
                                <span className="text-[10px] text-slate-500 font-mono bg-white px-1 rounded border border-slate-200">
                                  OCR: {resultSheet.ocrExtraction?.partyVotes?.[party] ?? '—'}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleRemoveParty(party)}
                                  className="text-slate-300 hover:text-rose-600 p-0.5 rounded transition-colors cursor-pointer"
                                  title={`Remove ${party} from breakdown`}
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                            {partyInfo?.name && (
                              <div className="text-[10px] text-slate-500 truncate mb-1" title={partyInfo.name}>
                                {partyInfo.name}
                              </div>
                            )}
                            <input
                              type="number"
                              min="0"
                              value={votes}
                              onChange={(e) => handlePartyVoteChange(party, parseInt(e.target.value, 10) || 0)}
                              className="w-full bg-white border border-slate-300 rounded px-2 py-1 text-xs font-mono font-bold text-slate-900 focus:outline-emerald-600 focus:ring-1 focus:ring-emerald-500"
                            />
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Overall Ballot Totals */}
              <div className="grid grid-cols-3 gap-3 pt-2 border-t border-slate-100">
                <div>
                  <label className="text-[11px] font-semibold text-slate-600 block mb-1">
                    Valid Votes Total
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={validVotes}
                    onChange={(e) => setValidVotes(parseInt(e.target.value, 10) || 0)}
                    className="w-full bg-slate-50 border border-slate-300 rounded px-2 py-1.5 text-xs font-mono font-bold"
                  />
                  <span className="text-[10px] text-slate-400 font-mono">
                    OCR: {resultSheet.ocrExtraction.validVotes}
                  </span>
                </div>
                <div>
                  <label className="text-[11px] font-semibold text-slate-600 block mb-1">
                    Rejected Ballots
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={rejectedVotes}
                    onChange={(e) => setRejectedVotes(parseInt(e.target.value, 10) || 0)}
                    className="w-full bg-slate-50 border border-slate-300 rounded px-2 py-1.5 text-xs font-mono font-bold"
                  />
                  <span className="text-[10px] text-slate-400 font-mono">
                    OCR: {resultSheet.ocrExtraction.rejectedVotes}
                  </span>
                </div>
                <div>
                  <label className="text-[11px] font-semibold text-slate-600 block mb-1">
                    Total Votes Cast
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={totalVotesCast}
                    onChange={(e) => setTotalVotesCast(parseInt(e.target.value, 10) || 0)}
                    className={`w-full border rounded px-2 py-1.5 text-xs font-mono font-bold ${
                      arithmeticMatches ? 'bg-slate-50 border-slate-300' : 'bg-rose-50 border-rose-400 text-rose-900'
                    }`}
                  />
                  <span className="text-[10px] text-slate-400 font-mono">
                    OCR: {resultSheet.ocrExtraction.totalVotesCast}
                  </span>
                </div>
              </div>

              {/* Correction Section */}
              <div className="pt-2 border-t border-slate-100 space-y-2">
                <label className="text-xs font-semibold text-slate-700 block">
                  Correction Reason (Required when adjusting transcribed figures):
                </label>
                <input
                  type="text"
                  placeholder="e.g., Visual inspection of Form EC8A confirms candidate score is 150 (OCR misread smudged ink as 142)."
                  value={correctionReason}
                  onChange={(e) => setCorrectionReason(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-300 rounded px-3 py-1.5 text-xs text-slate-900 focus:outline-emerald-600"
                />
                <button
                  type="button"
                  onClick={handleSaveCorrection}
                  disabled={isSubmitting}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-800 hover:bg-slate-900 text-white rounded text-xs font-semibold disabled:opacity-50 transition-colors"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>Save Corrected Transcription (Increments Version)</span>
                </button>
              </div>

              {/* Verifier Notes & Action Decision */}
              <div className="pt-3 border-t border-slate-200 space-y-3">
                <div>
                  <label className="text-xs font-semibold text-slate-700 block mb-1">
                    Verifier Notes & Observation Remarks:
                  </label>
                  <textarea
                    rows={2}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Enter observations on Presiding Officer stamps, signatures, legibility, and physical condition..."
                    className="w-full bg-slate-50 border border-slate-300 rounded p-2 text-xs text-slate-900 focus:outline-emerald-600"
                  />
                </div>

                {statusMessage && (
                  <div
                    className={`p-2.5 rounded text-xs font-medium ${
                      statusMessage.type === 'success'
                        ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                        : 'bg-rose-50 text-rose-800 border border-rose-200'
                    }`}
                  >
                    {statusMessage.text}
                  </div>
                )}

                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => handleReviewDecision('APPROVED')}
                    disabled={isSubmitting}
                    className="flex-1 py-2 px-3 bg-emerald-800 hover:bg-emerald-700 text-white font-bold rounded text-xs flex items-center justify-center gap-1.5 transition-colors shadow-2xs"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Mark as Verified</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleReviewDecision('DISCREPANCY_FLAGGED')}
                    disabled={isSubmitting}
                    className="flex-1 py-2 px-3 bg-rose-700 hover:bg-rose-800 text-white font-bold rounded text-xs flex items-center justify-center gap-1.5 transition-colors shadow-2xs"
                  >
                    <AlertTriangle className="w-4 h-4" />
                    <span>Flag Data Discrepancy</span>
                  </button>
                </div>
              </div>

              {/* Editorial / Regulatory Integrity Notice */}
              <div className="p-2.5 bg-slate-50 border border-slate-200 rounded text-[11px] text-slate-600 flex items-start gap-2">
                <Info className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
                <span>
                  <strong>Standard Methodology Protocol:</strong> Discrepancies identify arithmetic or transcription differences requiring human resolution. They must not be characterized as fraud. Machine extractions are never automatically verified.
                </span>
              </div>
            </div>
          )}

          {/* Tab: Ballot Statistics */}
          {activeWorkspaceTab === 'ballotStats' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-200">
                <div>
                  <h4 className="text-xs font-bold text-slate-800 uppercase flex items-center gap-1.5">
                    <Layers className="w-4 h-4 text-emerald-700" />
                    <span>Form EC8A Ballot Accounting (Section A)</span>
                  </h4>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Statutory ballot inventory reconciliation (Boxes 1–8) under Electoral Act 2022
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setBallotStats((prev) => ({
                      ...prev,
                      validVotes,
                      rejectedVotes,
                      totalVotesCast: validVotes + rejectedVotes,
                      totalUsedBallots: prev.spoiledBallots + rejectedVotes + validVotes,
                    }));
                    setStatusMessage({
                      type: 'success',
                      text: `Synchronized Section A valid (${validVotes}) and rejected (${rejectedVotes}) votes from Transcription Form.`,
                    });
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold transition-colors cursor-pointer"
                  title="Copy valid votes and rejected votes from Transcription Form"
                >
                  <RotateCcw className="w-3.5 h-3.5 text-slate-600" />
                  <span>Sync from Transcription Form</span>
                </button>
              </div>

              {/* Editable Section A Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                {/* 1. Registered Voters */}
                <div className="p-2.5 bg-slate-50 rounded-lg border border-slate-200">
                  <label className="text-[10px] text-slate-600 font-bold uppercase block mb-1">
                    1. Registered Voters (PU)
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={ballotStats.registeredVoters}
                    onChange={(e) =>
                      setBallotStats({ ...ballotStats, registeredVoters: parseInt(e.target.value, 10) || 0 })
                    }
                    className="w-full bg-white border border-slate-300 rounded px-2 py-1 text-xs font-mono font-bold text-slate-900 focus:outline-emerald-600"
                  />
                  <span className="text-[10px] text-slate-400 font-mono mt-0.5 block">
                    OCR: {resultSheet.ballotStatistics?.registeredVoters ?? '—'}
                  </span>
                </div>

                {/* 2. Accredited Voters */}
                <div className="p-2.5 bg-slate-50 rounded-lg border border-slate-200">
                  <label className="text-[10px] text-slate-600 font-bold uppercase block mb-1">
                    2. Accredited Voters (BVAS)
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={ballotStats.accreditedVoters}
                    onChange={(e) =>
                      setBallotStats({ ...ballotStats, accreditedVoters: parseInt(e.target.value, 10) || 0 })
                    }
                    className="w-full bg-white border border-slate-300 rounded px-2 py-1 text-xs font-mono font-bold text-slate-900 focus:outline-emerald-600"
                  />
                  <span className="text-[10px] text-slate-400 font-mono mt-0.5 block">
                    OCR: {resultSheet.ballotStatistics?.accreditedVoters ?? '—'}
                  </span>
                </div>

                {/* 3. Ballots Issued to PU */}
                <div className="p-2.5 bg-slate-50 rounded-lg border border-slate-200">
                  <label className="text-[10px] text-slate-600 font-bold uppercase block mb-1">
                    3. Ballots Issued to PU
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={ballotStats.ballotsIssued}
                    onChange={(e) =>
                      setBallotStats({ ...ballotStats, ballotsIssued: parseInt(e.target.value, 10) || 0 })
                    }
                    className="w-full bg-white border border-slate-300 rounded px-2 py-1 text-xs font-mono font-bold text-slate-900 focus:outline-emerald-600"
                  />
                  <span className="text-[10px] text-slate-400 font-mono mt-0.5 block">
                    OCR: {resultSheet.ballotStatistics?.ballotsIssued ?? '—'}
                  </span>
                </div>

                {/* 4. Unused Ballots */}
                <div className="p-2.5 bg-slate-50 rounded-lg border border-slate-200">
                  <label className="text-[10px] text-slate-600 font-bold uppercase block mb-1">
                    4. Unused Ballot Papers
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={ballotStats.unusedBallots}
                    onChange={(e) =>
                      setBallotStats({ ...ballotStats, unusedBallots: parseInt(e.target.value, 10) || 0 })
                    }
                    className="w-full bg-white border border-slate-300 rounded px-2 py-1 text-xs font-mono font-bold text-slate-900 focus:outline-emerald-600"
                  />
                  <span className="text-[10px] text-slate-400 font-mono mt-0.5 block">
                    OCR: {resultSheet.ballotStatistics?.unusedBallots ?? '—'}
                  </span>
                </div>

                {/* 5. Spoiled Ballots */}
                <div className="p-2.5 bg-slate-50 rounded-lg border border-slate-200">
                  <label className="text-[10px] text-slate-600 font-bold uppercase block mb-1">
                    5. Spoiled Ballot Papers
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={ballotStats.spoiledBallots}
                    onChange={(e) => {
                      const spoiled = parseInt(e.target.value, 10) || 0;
                      setBallotStats({
                        ...ballotStats,
                        spoiledBallots: spoiled,
                        totalUsedBallots: spoiled + ballotStats.rejectedVotes + ballotStats.validVotes,
                      });
                    }}
                    className="w-full bg-white border border-slate-300 rounded px-2 py-1 text-xs font-mono font-bold text-slate-900 focus:outline-emerald-600"
                  />
                  <span className="text-[10px] text-slate-400 font-mono mt-0.5 block">
                    OCR: {resultSheet.ballotStatistics?.spoiledBallots ?? '—'}
                  </span>
                </div>

                {/* 6. Rejected Ballots */}
                <div className="p-2.5 bg-slate-50 rounded-lg border border-slate-200">
                  <label className="text-[10px] text-slate-600 font-bold uppercase block mb-1">
                    6. Rejected Ballots
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={ballotStats.rejectedVotes}
                    onChange={(e) => {
                      const rej = parseInt(e.target.value, 10) || 0;
                      setBallotStats({
                        ...ballotStats,
                        rejectedVotes: rej,
                        totalVotesCast: rej + ballotStats.validVotes,
                        totalUsedBallots: ballotStats.spoiledBallots + rej + ballotStats.validVotes,
                      });
                      setRejectedVotes(rej);
                      setTotalVotesCast(rej + validVotes);
                    }}
                    className="w-full bg-white border border-slate-300 rounded px-2 py-1 text-xs font-mono font-bold text-slate-900 focus:outline-emerald-600"
                  />
                  <span className="text-[10px] text-slate-400 font-mono mt-0.5 block">
                    OCR: {resultSheet.ballotStatistics?.rejectedVotes ?? resultSheet.ocrExtraction?.rejectedVotes ?? '—'}
                  </span>
                </div>

                {/* 7. Total Valid Votes */}
                <div className="p-2.5 bg-slate-50 rounded-lg border border-slate-200">
                  <label className="text-[10px] text-slate-600 font-bold uppercase block mb-1">
                    7. Total Valid Votes
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={ballotStats.validVotes}
                    onChange={(e) => {
                      const val = parseInt(e.target.value, 10) || 0;
                      setBallotStats({
                        ...ballotStats,
                        validVotes: val,
                        totalVotesCast: val + ballotStats.rejectedVotes,
                        totalUsedBallots: ballotStats.spoiledBallots + ballotStats.rejectedVotes + val,
                      });
                      setValidVotes(val);
                      setTotalVotesCast(val + rejectedVotes);
                    }}
                    className="w-full bg-white border border-slate-300 rounded px-2 py-1 text-xs font-mono font-bold text-slate-900 focus:outline-emerald-600"
                  />
                  <span className="text-[10px] text-slate-400 font-mono mt-0.5 block">
                    Party Sum: {validVotes}
                  </span>
                </div>

                {/* 8. Total Used Ballots */}
                <div className="p-2.5 bg-slate-50 rounded-lg border border-slate-200">
                  <label className="text-[10px] text-slate-600 font-bold uppercase block mb-1">
                    8. Total Used Ballots (#5+#6+#7)
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={ballotStats.spoiledBallots + ballotStats.rejectedVotes + ballotStats.validVotes}
                    readOnly
                    className="w-full bg-slate-100 border border-slate-300 rounded px-2 py-1 text-xs font-mono font-bold text-slate-800 cursor-not-allowed"
                  />
                  <span className="text-[10px] text-emerald-700 font-mono mt-0.5 block">
                    Formula: #5 + #6 + #7
                  </span>
                </div>
              </div>

              {/* Document Serial Number & Presiding Officer Metadata */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
                <div>
                  <label className="text-[10px] font-semibold text-slate-600 block mb-1">
                    Form EC8A Serial Number (S/N)
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. S/N 0001916"
                    value={ballotStats.serialNumber}
                    onChange={(e) => setBallotStats({ ...ballotStats, serialNumber: e.target.value })}
                    className="w-full bg-white border border-slate-300 rounded px-2 py-1 text-xs font-mono text-slate-900"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-semibold text-slate-600 block mb-1">
                    Presiding Officer Name
                  </label>
                  <input
                    type="text"
                    placeholder="Officer name as signed"
                    value={ballotStats.presidingOfficerName}
                    onChange={(e) => setBallotStats({ ...ballotStats, presidingOfficerName: e.target.value })}
                    className="w-full bg-white border border-slate-300 rounded px-2 py-1 text-xs text-slate-900"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-semibold text-slate-600 block mb-1">
                    Election Date on Form
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. 18th July 2026"
                    value={ballotStats.electionDateOnForm}
                    onChange={(e) => setBallotStats({ ...ballotStats, electionDateOnForm: e.target.value })}
                    className="w-full bg-white border border-slate-300 rounded px-2 py-1 text-xs text-slate-900"
                  />
                </div>
              </div>

              {/* Statutory Reconciliation Checks */}
              {(() => {
                const totalUsed = ballotStats.spoiledBallots + ballotStats.rejectedVotes + ballotStats.validVotes;
                const totalAccounted = ballotStats.unusedBallots + totalUsed;
                const isInventoryBalanced = totalAccounted === ballotStats.ballotsIssued && ballotStats.ballotsIssued > 0;
                const inventoryVariance = Math.abs(totalAccounted - ballotStats.ballotsIssued);

                const totalCast = ballotStats.rejectedVotes + ballotStats.validVotes;
                const isOverVoting = ballotStats.accreditedVoters > 0 && totalCast > ballotStats.accreditedVoters;
                const turnout =
                  ballotStats.registeredVoters > 0
                    ? ((ballotStats.accreditedVoters / ballotStats.registeredVoters) * 100).toFixed(1)
                    : '—';

                return (
                  <div className="space-y-2 pt-2 border-t border-slate-200">
                    {/* Check 1: Ballot Allocation */}
                    <div
                      className={`p-3 rounded-lg border text-xs space-y-1 ${
                        isInventoryBalanced
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                          : 'bg-amber-50 border-amber-200 text-amber-900'
                      }`}
                    >
                      <div className="flex items-center justify-between font-bold">
                        <span className="flex items-center gap-1.5">
                          {isInventoryBalanced ? (
                            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                          ) : (
                            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                          )}
                          <span>Ballot Inventory Allocation Check (Section A #3 vs #4+#5+#6+#7)</span>
                        </span>
                        <span className="font-mono text-[11px] uppercase">
                          {isInventoryBalanced ? 'Balanced (100% Accounted)' : `Variance: ${inventoryVariance} Ballots`}
                        </span>
                      </div>
                      <p className="text-[11px]">
                        Ballots Issued ({ballotStats.ballotsIssued}) vs Accounted ({ballotStats.unusedBallots} unused + {ballotStats.spoiledBallots} spoiled + {ballotStats.rejectedVotes} rejected + {ballotStats.validVotes} valid = {totalAccounted}).
                        {!isInventoryBalanced && ' Any discrepancy between issued ballots and the accounted total must be verified against physical Form EC8A.'}
                      </p>
                    </div>

                    {/* Check 2: BVAS Accreditation & Over-Voting Check */}
                    <div
                      className={`p-3 rounded-lg border text-xs space-y-1 ${
                        isOverVoting
                          ? 'bg-rose-50 border-rose-300 text-rose-900'
                          : 'bg-slate-50 border-slate-200 text-slate-800'
                      }`}
                    >
                      <div className="flex items-center justify-between font-bold">
                        <span className="flex items-center gap-1.5">
                          {isOverVoting ? (
                            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                          ) : (
                            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                          )}
                          <span>BVAS Accreditation vs Votes Cast (#2 vs #6+#7)</span>
                        </span>
                        <span className="font-mono text-[11px]">
                          Turnout: {turnout}% ({ballotStats.accreditedVoters} / {ballotStats.registeredVoters})
                        </span>
                      </div>
                      <p className="text-[11px]">
                        Total Votes Cast: {totalCast} (Valid: {ballotStats.validVotes} + Rejected: {ballotStats.rejectedVotes}).
                        {isOverVoting ? (
                          <strong className="text-rose-700 ml-1">
                            Warning: Over-voting detected. Total votes cast ({totalCast}) exceeds accredited voters ({ballotStats.accreditedVoters}).
                          </strong>
                        ) : (
                          <span className="text-emerald-700 ml-1">
                            Votes cast are within accredited voters boundary.
                          </span>
                        )}
                      </p>
                    </div>
                  </div>
                );
              })()}

              {/* Section A Save Controls */}
              <div className="pt-2 border-t border-slate-200 space-y-2">
                <label className="text-xs font-semibold text-slate-700 block">
                  Verification / Adjustment Reason:
                </label>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    placeholder="e.g., Human verification of Form EC8A Section A: Ballots Issued is 750, Unused is 230..."
                    value={ballotStatsReason}
                    onChange={(e) => setBallotStatsReason(e.target.value)}
                    className="flex-1 bg-white border border-slate-300 rounded px-3 py-1.5 text-xs text-slate-900 focus:outline-emerald-600"
                  />
                  <button
                    type="button"
                    onClick={handleSaveBallotStats}
                    disabled={isSubmitting}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-emerald-800 hover:bg-emerald-900 text-white rounded text-xs font-bold disabled:opacity-50 transition-colors shadow-2xs cursor-pointer shrink-0"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>Save Ballot Statistics (Section A)</span>
                  </button>
                </div>
              </div>

              {statusMessage && (
                <div
                  className={`p-2.5 rounded text-xs font-medium ${
                    statusMessage.type === 'success'
                      ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                      : 'bg-rose-50 text-rose-800 border border-rose-200'
                  }`}
                >
                  {statusMessage.text}
                </div>
              )}
            </div>
          )}

          {/* Tab 2: Version History */}
          {activeWorkspaceTab === 'history' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between text-xs text-slate-500 pb-2 border-b border-slate-100">
                <span className="font-semibold text-slate-700">Transcription Revisions</span>
                <span className="text-[11px] font-mono">Current: v{resultSheet.version}</span>
              </div>
              <div className="space-y-2">
                {versionHistory.map((v, idx) => (
                  <div key={idx} className="p-3 bg-slate-50 rounded border border-slate-200 text-xs space-y-1">
                    <div className="flex items-center justify-between font-bold">
                      <span className="font-mono text-slate-900">Version {v.versionNumber} ({v.actionType})</span>
                      <span className="text-slate-400 font-mono text-[10px]">
                        {new Date(v.timestamp).toLocaleString()}
                      </span>
                    </div>
                    <div className="text-slate-600">
                      <span className="font-semibold text-slate-700">Editor:</span> {v.actor}
                    </div>
                    <div className="text-slate-500 italic text-[11px]">
                      "{v.reason}"
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Tab 3: Reviewer Audit Trail */}
          {activeWorkspaceTab === 'audit' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between text-xs text-slate-500 pb-2 border-b border-slate-100">
                <span className="font-semibold text-slate-700">Tamper-Evident Reviewer Actions</span>
                <span className="text-[11px] font-mono">{auditLogs.length} entries</span>
              </div>
              <div className="space-y-2 max-h-80 overflow-y-auto">
                {auditLogs.map((log, idx) => (
                  <div key={idx} className="p-2.5 bg-slate-50 rounded border border-slate-200 text-xs space-y-0.5">
                    <div className="flex items-center justify-between font-mono text-[11px]">
                      <span className="font-bold text-slate-900">{log.action}</span>
                      <span className="text-slate-400">{new Date(log.timestamp).toLocaleTimeString()}</span>
                    </div>
                    <div className="text-slate-600 text-[11px]">
                      <span className="font-semibold">Actor:</span> {log.actor}
                    </div>
                    <div className="text-slate-500 text-[11px]">{log.details}</div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
