import { Election, ElectionSummary, State, LGA, Ward, PollingUnit, Discrepancy, IncidentReport } from '../types';

const API_BASE = '/api/v1';

// Resilient fetch wrapper with retry capability for dev server restarts and transient network disruptions
async function customFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const maxRetries = 2;
  let lastErr: any;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const res = await window.fetch(input, init);
      return res;
    } catch (err: any) {
      lastErr = err;
      if (attempt < maxRetries) {
        await new Promise((r) => setTimeout(r, 250 * (attempt + 1)));
      }
    }
  }
  throw lastErr;
}

const fetch = customFetch;

export async function fetchHealth() {
  const res = await fetch(`${API_BASE}/health`);
  if (!res.ok) throw new Error('Health check failed');
  return res.json();
}

export async function fetchElections(): Promise<{ data: Election[]; total: number }> {
  const res = await fetch(`${API_BASE}/elections`);
  if (!res.ok) throw new Error('Failed to fetch elections');
  return res.json();
}

export async function fetchElectionSummary(
  electionId: string,
  state?: string,
  lga?: string,
  ward?: string
): Promise<{ data: ElectionSummary }> {
  const targetId = electionId || 'elec-2026-gov-osun';
  const params = new URLSearchParams();
  if (state) params.set('state', state);
  if (lga) params.set('lga', lga);
  if (ward) params.set('ward', ward);
  const res = await fetch(`${API_BASE}/elections/${targetId}/summary?${params.toString()}`);
  if (!res.ok) throw new Error('Failed to fetch election summary');
  return res.json();
}

export async function fetchUploadProgress(electionId: string, state?: string, lga?: string, ward?: string) {
  const targetId = electionId || 'elec-2026-gov-osun';
  const params = new URLSearchParams();
  if (state) params.set('state', state);
  if (lga) params.set('lga', lga);
  if (ward) params.set('ward', ward);
  const res = await fetch(`${API_BASE}/elections/${targetId}/upload-progress?${params.toString()}`);
  if (!res.ok) throw new Error('Failed to fetch upload progress');
  return res.json();
}

export async function fetchVerificationSummary(electionId: string) {
  const targetId = electionId || 'elec-2026-gov-osun';
  const res = await fetch(`${API_BASE}/elections/${targetId}/verification-summary`);
  if (!res.ok) throw new Error('Failed to fetch verification summary');
  return res.json();
}

export async function fetchStates(): Promise<{ data: State[]; total: number }> {
  const res = await fetch(`${API_BASE}/states`);
  if (!res.ok) throw new Error('Failed to fetch states');
  return res.json();
}

export async function fetchLgas(state?: string): Promise<{ data: LGA[]; total: number }> {
  const params = new URLSearchParams();
  if (state) params.set('state', state);
  const res = await fetch(`${API_BASE}/lgas?${params.toString()}`);
  if (!res.ok) throw new Error('Failed to fetch LGAs');
  return res.json();
}

export async function fetchWards(lga?: string, state?: string): Promise<{ data: Ward[]; total: number }> {
  const params = new URLSearchParams();
  if (lga) params.set('lga', lga);
  if (state) params.set('state', state);
  const res = await fetch(`${API_BASE}/wards?${params.toString()}`);
  if (!res.ok) throw new Error('Failed to fetch wards');
  return res.json();
}

export async function fetchPollingUnits(params: {
  electionId?: string;
  state?: string;
  lga?: string;
  ward?: string;
  uploadStatus?: string;
  verificationStatus?: string;
  search?: string;
  limit?: number;
  offset?: number;
}): Promise<{
  data: PollingUnit[];
  pagination: { total: number; limit: number; offset: number; hasMore: boolean };
  expectedStats?: {
    totalLgas: number;
    totalWards: number;
    expectedPus: number;
    registeredVoters: number;
    pvcsCollected: number;
    pvcCollectionRate: number;
    uploadedCount: number;
    verifiedCount: number;
    awaitingUploadCount: number;
  };
}> {
  const q = new URLSearchParams();
  if (params.electionId) q.set('electionId', params.electionId);
  if (params.state) q.set('state', params.state);
  if (params.lga) q.set('lga', params.lga);
  if (params.ward) q.set('ward', params.ward);
  if (params.uploadStatus) q.set('uploadStatus', params.uploadStatus);
  if (params.verificationStatus) q.set('verificationStatus', params.verificationStatus);
  if (params.search) q.set('search', params.search);
  if (params.limit) q.set('limit', String(params.limit));
  if (params.offset) q.set('offset', String(params.offset));

  const res = await fetch(`${API_BASE}/polling-units?${q.toString()}`);
  if (!res.ok) throw new Error('Failed to fetch polling units');
  return res.json();
}

export async function fetchPollingUnitDetail(id: string) {
  const res = await fetch(`${API_BASE}/polling-units/${id}`);
  if (!res.ok) throw new Error('Failed to fetch polling unit detail');
  return res.json();
}

export async function fetchPublishedDiscrepancies(electionId: string): Promise<{ data: Discrepancy[]; total: number }> {
  const res = await fetch(`${API_BASE}/elections/${electionId}/published-discrepancies`);
  if (!res.ok) throw new Error('Failed to fetch discrepancies');
  return res.json();
}

export async function fetchPublishedIncidents(electionId: string): Promise<{ data: IncidentReport[]; total: number }> {
  const res = await fetch(`${API_BASE}/elections/${electionId}/published-incidents`);
  if (!res.ok) throw new Error('Failed to fetch published incidents');
  return res.json();
}

export async function fetchObserverIncidents(electionId: string): Promise<{ data: IncidentReport[]; total: number }> {
  const res = await fetch(`${API_BASE}/elections/${electionId}/all-incidents`, {
    headers: getAuthHeaders(),
  });
  if (!res.ok) throw new Error('Failed to fetch observer incidents');
  return res.json();
}

export async function approveAndPublishIncident(
  id: string,
  payload?: {
    verificationNotes?: string;
    verifierName?: string;
    isPublished?: boolean;
  }
): Promise<{ data: IncidentReport; message: string }> {
  const res = await fetch(`${API_BASE}/observer/incidents/${encodeURIComponent(id)}/approve-publish`, {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify(payload || { isPublished: true }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Failed to approve and publish incident report');
  }
  return res.json();
}

export async function submitIncidentReport(payload: {
  electionId?: string;
  category: string;
  stateCode?: string;
  stateName: string;
  lgaCode?: string;
  lgaName: string;
  pollingUnitCode?: string;
  pollingUnitName?: string;
  description: string;
  severity: string;
  observerBadge?: string;
  evidenceCount?: number;
  evidenceKey?: string;
  evidenceFilename?: string;
  evidenceHash?: string;
  evidenceUrl?: string;
  evidenceMimeType?: string;
  evidenceDataUrl?: string;
}) {
  const res = await fetch(`${API_BASE}/observer/incidents`, {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error('Failed to submit incident report');
  return res.json();
}

export async function fetchIncidentById(id: string): Promise<{ data: IncidentReport }> {
  const res = await fetch(`${API_BASE}/observer/incidents/${encodeURIComponent(id)}`);
  if (!res.ok) throw new Error('Failed to fetch incident report details');
  return res.json();
}

export async function updateIncidentReport(
  id: string,
  payload: {
    category?: string;
    severity?: string;
    stateCode?: string;
    stateName?: string;
    lgaCode?: string;
    lgaName?: string;
    pollingUnitCode?: string;
    pollingUnitName?: string;
    description?: string;
    status?: string;
    isPublished?: boolean;
    verificationNotes?: string;
    reopenedReason?: string;
    evidenceKey?: string;
    evidenceFilename?: string;
    evidenceHash?: string;
    evidenceUrl?: string;
    evidenceMimeType?: string;
    evidenceDataUrl?: string;
    evidenceCount?: number;
  }
): Promise<{ data: IncidentReport; message: string }> {
  const res = await fetch(`${API_BASE}/observer/incidents/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: getAuthHeaders(),
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Failed to update incident report');
  }
  return res.json();
}

export async function deleteIncidentReport(id: string): Promise<{ message: string; deletedId: string }> {
  const res = await fetch(`${API_BASE}/observer/incidents/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: getAuthHeaders(),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Failed to delete incident report');
  }
  return res.json();
}

export async function reviewVerificationRecord(
  resultSheetId: string,
  decision: 'APPROVED' | 'DISCREPANCY_FLAGGED',
  notes: string,
  verifierName?: string
) {
  const res = await fetch(`${API_BASE}/verification/${resultSheetId}/review`, {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify({ decision, notes, verifierName }),
  });
  if (!res.ok) throw new Error('Failed to submit verification review');
  return res.json();
}

export async function correctTranscription(
  resultSheetId: string,
  data: {
    validVotes: number;
    rejectedVotes: number;
    totalVotesCast: number;
    partyVotes: Record<string, number>;
    correctionReason: string;
    verifierName?: string;
    ballotStatistics?: any;
  }
) {
  const res = await fetch(`${API_BASE}/verification/${resultSheetId}/correct-transcription`, {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify(data),
  });
  if (!res.ok) throw new Error('Failed to correct transcription');
  return res.json();
}

export async function updateBallotStatistics(
  resultSheetId: string,
  data: {
    ballotStatistics: any;
    reason: string;
    verifierName?: string;
  }
) {
  const res = await fetch(`${API_BASE}/verification/${resultSheetId}/ballot-statistics`, {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify(data),
  });
  if (!res.ok) throw new Error('Failed to update ballot statistics');
  return res.json();
}

export async function fetchVerificationHistory(resultSheetId: string) {
  const res = await fetch(`${API_BASE}/verification/${resultSheetId}/history`);
  if (!res.ok) throw new Error('Failed to fetch verification history');
  return res.json();
}

export async function fetchIngestionStatus() {
  const res = await fetch(`${API_BASE}/admin/ingestion/status`);
  if (!res.ok) throw new Error('Failed to fetch ingestion status');
  return res.json();
}

export async function triggerIngestionRun(
  adapter = 'InecApprovedSourceAdapter',
  electionId = 'elec-2026-gov-osun',
  maxWards = 20
) {
  const res = await fetch(`${API_BASE}/admin/ingestion/run`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ adapter, electionId, maxWards }),
  });
  if (!res.ok) throw new Error('Failed to trigger ingestion run');
  return res.json();
}

export async function testSourceConnection(adapter = 'InecApprovedSourceAdapter') {
  const res = await fetch(`${API_BASE}/admin/ingestion/test-connection`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ adapter }),
  });
  if (!res.ok) throw new Error('Failed to test source connection');
  return res.json();
}

export async function fetchSchedulerConfig() {
  const res = await fetch(`${API_BASE}/admin/ingestion/scheduler`);
  if (!res.ok) throw new Error('Failed to fetch scheduler configuration');
  return res.json();
}

export async function updateSchedulerConfig(data: {
  enabled?: boolean;
  intervalMinutes?: number;
  adapter?: string;
  targetElectionId?: string;
}) {
  const res = await fetch(`${API_BASE}/admin/ingestion/scheduler`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  if (!res.ok) throw new Error('Failed to update scheduler configuration');
  return res.json();
}

export async function fetchIngestionJobs() {
  const res = await fetch(`${API_BASE}/admin/ingestion/jobs`);
  if (!res.ok) throw new Error('Failed to fetch ingestion jobs');
  return res.json();
}

export async function fetchAuditLogs() {
  const res = await fetch(`${API_BASE}/admin/audit-logs`);
  if (!res.ok) throw new Error('Failed to fetch audit logs');
  return res.json();
}

export async function setDataSourceMode(mode: string) {
  const res = await fetch(`${API_BASE}/admin/set-data-source`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mode }),
  });
  if (!res.ok) throw new Error('Failed to set data source mode');
  return res.json();
}

// Advanced Analytics & Discrepancies
export async function fetchAnalyticsOverview(params: {
  electionId?: string;
  state?: string;
  lga?: string;
  ward?: string;
  verificationStatus?: string;
}) {
  const q = new URLSearchParams();
  if (params.electionId) q.set('electionId', params.electionId);
  if (params.state) q.set('state', params.state);
  if (params.lga) q.set('lga', params.lga);
  if (params.ward) q.set('ward', params.ward);
  if (params.verificationStatus) q.set('verificationStatus', params.verificationStatus);

  const res = await fetch(`${API_BASE}/analytics/overview?${q.toString()}`);
  if (!res.ok) throw new Error('Failed to fetch analytics overview');
  return res.json();
}

export async function fetchCandidateComparisons(params: {
  electionId?: string;
  level?: string;
  filterValue?: string;
}) {
  const q = new URLSearchParams();
  if (params.electionId) q.set('electionId', params.electionId);
  if (params.level) q.set('level', params.level);
  if (params.filterValue) q.set('filterValue', params.filterValue);

  const res = await fetch(`${API_BASE}/analytics/candidate-comparisons?${q.toString()}`);
  if (!res.ok) throw new Error('Failed to fetch candidate comparisons');
  return res.json();
}

export async function fetchStatisticalAnomalies(params?: {
  electionId?: string;
  ruleName?: string;
  severity?: string;
}) {
  const q = new URLSearchParams();
  if (params?.electionId) q.set('electionId', params.electionId);
  if (params?.ruleName) q.set('ruleName', params.ruleName);
  if (params?.severity) q.set('severity', params.severity);

  const res = await fetch(`${API_BASE}/analytics/anomalies?${q.toString()}`);
  if (!res.ok) throw new Error('Failed to fetch statistical anomalies');
  return res.json();
}

export async function fetchDataQualityAlerts(params?: {
  electionId?: string;
  severity?: string;
  status?: string;
}) {
  const q = new URLSearchParams();
  if (params?.electionId) q.set('electionId', params.electionId);
  if (params?.severity) q.set('severity', params.severity);
  if (params?.status) q.set('status', params.status);

  const res = await fetch(`${API_BASE}/analytics/alerts?${q.toString()}`);
  if (!res.ok) throw new Error('Failed to fetch data quality alerts');
  return res.json();
}

export async function updateDataQualityAlert(
  alertId: string,
  payload: {
    status: string;
    assignedTo?: string;
    reviewNotes?: string;
    reviewerName?: string;
  }
) {
  const res = await fetch(`${API_BASE}/analytics/alerts/${alertId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error('Failed to update alert');
  return res.json();
}

export async function fetchSourceDocumentChanges(params?: {
  electionId?: string;
  pollingUnitCode?: string;
}) {
  const q = new URLSearchParams();
  if (params?.electionId) q.set('electionId', params.electionId);
  if (params?.pollingUnitCode) q.set('pollingUnitCode', params.pollingUnitCode);

  const res = await fetch(`${API_BASE}/analytics/source-changes?${q.toString()}`);
  if (!res.ok) throw new Error('Failed to fetch source document changes');
  return res.json();
}

export async function fetchHistoricalComparisons(resultSheetId: string) {
  const res = await fetch(`${API_BASE}/analytics/historical-comparisons/${resultSheetId}`);
  if (!res.ok) throw new Error('Failed to fetch historical comparisons');
  return res.json();
}

export function getAnalyticsCsvExportUrl(electionId: string, state?: string) {
  const q = new URLSearchParams();
  q.set('electionId', electionId);
  if (state) q.set('state', state);
  return `${API_BASE}/analytics/reports/export?${q.toString()}`;
}

// ==========================================
// Administrative Command Centre Endpoints
// ==========================================

export async function fetchCommandCenterMetrics() {
  const res = await fetch(`${API_BASE}/admin/command-center/metrics`);
  if (!res.ok) throw new Error('Failed to fetch command center metrics');
  return res.json();
}

export async function fetchAdminUsers(params?: { role?: string; isActive?: boolean; search?: string }) {
  const q = new URLSearchParams();
  if (params?.role) q.set('role', params.role);
  if (params?.isActive !== undefined) q.set('isActive', String(params.isActive));
  if (params?.search) q.set('search', params.search);

  const res = await fetch(`${API_BASE}/admin/users?${q.toString()}`);
  if (!res.ok) throw new Error('Failed to fetch admin users');
  return res.json();
}

export async function createAdminUser(data: any) {
  const res = await fetch(`${API_BASE}/admin/users`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || err.detail || 'Failed to create user');
  }
  return res.json();
}

export async function updateAdminUser(id: string, data: any) {
  const res = await fetch(`${API_BASE}/admin/users/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || err.detail || 'Failed to update user');
  }
  return res.json();
}

export async function toggleUserStatus(id: string) {
  const res = await fetch(`${API_BASE}/admin/users/${id}/toggle-status`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...getAuthHeaders(),
    },
  });
  if (!res.ok) throw new Error('Failed to toggle user status');
  return res.json();
}

export async function approveStaffUser(id: string, data?: { role?: string; jurisdiction?: string; badge?: string }) {
  const res = await fetch(`${API_BASE}/admin/users/${id}/approve`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...getAuthHeaders(),
    },
    body: JSON.stringify(data || {}),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Failed to approve staff user');
  }
  return res.json();
}

export async function rejectStaffUser(id: string) {
  const res = await fetch(`${API_BASE}/admin/users/${id}/reject`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...getAuthHeaders(),
    },
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Failed to reject staff user');
  }
  return res.json();
}

export async function resetUserAccess(id: string) {
  const res = await fetch(`${API_BASE}/admin/users/${id}/reset-access`, {
    method: 'POST',
  });
  if (!res.ok) throw new Error('Failed to reset user access');
  return res.json();
}

export async function deleteAdminUser(id: string) {
  const res = await fetch(`${API_BASE}/admin/users/${id}`, {
    method: 'DELETE',
  });
  if (!res.ok) throw new Error('Failed to delete user');
  return res.json();
}

export async function fetchAuditLogsExport() {
  const res = await fetch(`${API_BASE}/admin/audit-logs/export`);
  if (!res.ok) throw new Error('Failed to export audit logs');
  return res.json();
}

export async function fetchVerifierSupervision() {
  const res = await fetch(`${API_BASE}/admin/supervision/verifiers`);
  if (!res.ok) throw new Error('Failed to fetch verifier supervision data');
  return res.json();
}

export async function reassignDisputedResult(resultSheetId: string, secondaryVerifierName: string, reason: string) {
  const res = await fetch(`${API_BASE}/admin/supervision/reassign-disputed`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ resultSheetId, secondaryVerifierName, reason }),
  });
  if (!res.ok) throw new Error('Failed to reassign disputed result');
  return res.json();
}

export async function verifyObserverCredentials(observerId: string, badge: string) {
  const res = await fetch(`${API_BASE}/admin/observers/${observerId}/verify-credentials`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ badge }),
  });
  if (!res.ok) throw new Error('Failed to verify observer credentials');
  return res.json();
}

export async function publishProtectedIncident(incidentId: string, publishNotes?: string) {
  const res = await fetch(`${API_BASE}/admin/incidents/${incidentId}/publish`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ publishNotes }),
  });
  if (!res.ok) throw new Error('Failed to publish protected incident');
  return res.json();
}

export async function pauseIngestionScheduler(paused: boolean) {
  const res = await fetch(`${API_BASE}/admin/operations/pause-scheduler`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ paused }),
  });
  if (!res.ok) throw new Error('Failed to update scheduler state');
  return res.json();
}

export async function clearVolatileCache() {
  const res = await fetch(`${API_BASE}/admin/operations/clear-cache`, {
    method: 'POST',
  });
  if (!res.ok) throw new Error('Failed to clear volatile cache');
  return res.json();
}

export async function triggerSystemDiagnostics() {
  const res = await fetch(`${API_BASE}/admin/operations/diagnostics`);
  if (!res.ok) throw new Error('Failed to run system diagnostics');
  return res.json();
}

export async function retryFailedJob(jobId: string) {
  const res = await fetch(`${API_BASE}/admin/operations/retry-job/${jobId}`, {
    method: 'POST',
  });
  if (!res.ok) throw new Error('Failed to retry job');
  return res.json();
}

export async function fetchConfigElections() {
  const res = await fetch(`${API_BASE}/admin/config/elections`);
  if (!res.ok) throw new Error('Failed to fetch elections configuration');
  return res.json();
}

export async function createConfigElection(data: any) {
  const res = await fetch(`${API_BASE}/admin/config/elections`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Failed to save election configuration');
  }
  return res.json();
}

export async function updateConfigElection(id: string, data: any) {
  const res = await fetch(`${API_BASE}/admin/config/elections/${encodeURIComponent(id)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Failed to update election configuration');
  }
  return res.json();
}

export async function deleteConfigElection(id: string) {
  const res = await fetch(`${API_BASE}/admin/config/elections/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Failed to delete election configuration');
  }
  return res.json();
}

export async function fetchConfigCandidates() {
  const res = await fetch(`${API_BASE}/admin/config/candidates`);
  if (!res.ok) throw new Error('Failed to fetch candidates configuration');
  return res.json();
}

export async function createConfigCandidate(data: any) {
  const res = await fetch(`${API_BASE}/admin/config/candidates`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  if (!res.ok) throw new Error('Failed to save candidate');
  return res.json();
}

export async function fetchConfigParties() {
  const res = await fetch(`${API_BASE}/admin/config/parties`);
  if (!res.ok) throw new Error('Failed to fetch parties');
  return res.json();
}

export async function uploadEvidenceFile(filename: string, fileContentBase64: string, contentType?: string) {
  const res = await fetch(`${API_BASE}/evidence/upload`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ filename, fileContentBase64, contentType }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || err.detail || 'Failed to upload and validate evidence');
  }
  return res.json();
}

export async function fetchSystemHealth() {
  const res = await fetch(`${API_BASE}/health`);
  if (!res.ok) throw new Error('Health probe returned unhealthy status');
  return res.json();
}

export async function fetchReadinessProbe() {
  const res = await fetch(`${API_BASE}/health/ready`);
  if (!res.ok) throw new Error('Service is not ready');
  return res.json();
}

export async function fetchReadinessStatus() {
  const res = await fetch(`${API_BASE}/admin/readiness/status`);
  if (!res.ok) throw new Error('Failed to fetch readiness status');
  return res.json();
}

export async function runReadinessDrill(drillType: string) {
  const res = await fetch(`${API_BASE}/admin/readiness/run-drill`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ drillType }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Failed to execute drill');
  }
  return res.json();
}

export async function toggleReadinessChecklist(checklist: string, taskId: string) {
  const res = await fetch(`${API_BASE}/admin/readiness/toggle-checklist`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ checklist, taskId }),
  });
  if (!res.ok) throw new Error('Failed to toggle checklist task');
  return res.json();
}

export async function purgeDemonstrationData() {
  const res = await fetch(`${API_BASE}/admin/data/purge-demo`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Failed to purge demo data');
  }
  return res.json();
}

export async function importRegisteredVotersFile(payload: {
  fileBase64?: string;
  fileName?: string;
  records?: Array<{
    state: string;
    registeredVoters: number;
    pvcsCollected?: number;
    pvcCollectionRate?: number;
    totalPus?: number;
    totalWards?: number;
    totalLgas?: number;
  }>;
}) {
  const res = await fetch(`${API_BASE}/geography/registered-voters/import`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Failed to import Registered Voters Excel file');
  }
  return res.json();
}

export async function triggerOcrTranscription(resultSheetId: string, forceRefresh = true) {
  const res = await fetch(`${API_BASE}/ocr/transcribe-sheet/${encodeURIComponent(resultSheetId)}`, {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify({ forceRefresh }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'AI OCR transcription failed');
  }
  return res.json();
}

export async function triggerBatchOcrTranscription(electionId = 'elec-2026-gov-osun', limit = 6) {
  const res = await fetch(`${API_BASE}/ocr/transcribe-batch`, {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify({ electionId, limit }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Batch AI OCR failed');
  }
  return res.json();
}

export async function uploadAndTranscribeFormEc8a(payload: {
  imageBase64: string;
  mimeType?: string;
  fileName?: string;
  electionId?: string;
}) {
  const res = await fetch(`${API_BASE}/ocr/upload-and-transcribe`, {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Failed to transcribe uploaded Form EC8A');
  }
  return res.json();
}

export async function fetchStorageSummary() {
  const res = await fetch(`${API_BASE}/admin/storage/summary`);
  if (!res.ok) throw new Error('Failed to fetch storage summary');
  return res.json();
}

export async function fetchStorageFiles(params?: {
  search?: string;
  type?: string;
  status?: string;
  limit?: number;
  offset?: number;
}) {
  const q = new URLSearchParams();
  if (params?.search) q.set('search', params.search);
  if (params?.type) q.set('type', params.type);
  if (params?.status) q.set('status', params.status);
  if (params?.limit) q.set('limit', String(params.limit));
  if (params?.offset) q.set('offset', String(params.offset));

  const res = await fetch(`${API_BASE}/admin/storage/files?${q.toString()}`);
  if (!res.ok) throw new Error('Failed to fetch storage files');
  return res.json();
}

export async function deleteStorageFile(id: string) {
  const res = await fetch(`${API_BASE}/admin/storage/files/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Failed to delete file from storage');
  }
  return res.json();
}

export async function editStorageFile(id: string, updates: any) {
  const res = await fetch(`${API_BASE}/admin/storage/files/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(updates),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Failed to update file metadata');
  }
  return res.json();
}

export async function initGcsFolders() {
  const res = await fetch(`${API_BASE}/admin/storage/init-folders`, {
    method: 'POST',
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Failed to initialize GCS bucket folders');
  }
  return res.json();
}

export async function fetchOcrQuotaStatus() {
  const res = await fetch(`${API_BASE}/ocr/quota-status`);
  if (!res.ok) throw new Error('Failed to fetch OCR quota status');
  return res.json();
}

export async function setCustomGeminiApiKey(
  apiKey: string,
  provider: string = 'groq',
  model?: string
) {
  const res = await fetch(`${API_BASE}/ocr/api-key`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ apiKey, provider, model }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Failed to update AI OCR configuration');
  }
  return res.json();
}

export async function testGeminiOcrConnection(
  provider?: string,
  model?: string,
  apiKey?: string
) {
  const res = await fetch(`${API_BASE}/ocr/test-connection`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ provider, model, apiKey }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'AI OCR connection test failed');
  }
  return res.json();
}

export function getAuthHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  try {
    const token = localStorage.getItem('neramp_mgmt_token');
    if (token) headers['Authorization'] = `Bearer ${token}`;
    const userJson = localStorage.getItem('neramp_mgmt_auth_user');
    if (userJson) {
      const u = JSON.parse(userJson);
      if (u?.email) headers['x-actor-email'] = u.email;
      if (u?.role) headers['x-actor-role'] = u.role;
      if (u?.name || u?.fullName) headers['x-actor-name'] = u.name || u.fullName;
    }
  } catch {}
  return headers;
}

// Permanent Management Authentication
export async function loginManagement(email: string, password?: string) {
  const res = await fetch(`${API_BASE}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Authentication failed');
  }
  return res.json();
}

export async function registerManagement(data: {
  fullName: string;
  email: string;
  password: string;
  role?: string;
  badge?: string;
  jurisdiction?: string;
}) {
  const res = await fetch(`${API_BASE}/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Registration failed');
  }
  return res.json();
}

export async function sendSessionHeartbeat(sessionId: string, userEmail?: string) {
  try {
    await fetch(`${API_BASE}/auth/session-heartbeat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId, userEmail }),
    });
  } catch {
    // Non-blocking
  }
}

export async function logoutManagement(sessionId?: string, userEmail?: string) {
  try {
    await fetch(`${API_BASE}/auth/logout`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId, userEmail }),
    });
  } catch {
    // Non-blocking
  }
}

// Super Admin Management Monitoring Logs
export async function fetchManagementMonitoring() {
  const res = await fetch(`${API_BASE}/admin/management-monitoring`, {
    headers: getAuthHeaders(),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Failed to fetch management monitoring logs');
  }
  return res.json();
}

// Live Collation Loop Extraction APIs
export async function fetchLoopExtractionStatus() {
  const res = await fetch(`${API_BASE}/admin/ingestion/loop/status`);
  if (!res.ok) throw new Error('Failed to fetch loop status');
  return res.json();
}

export async function startLiveLoopExtraction(intervalMinutes: number, electionId?: string, maxWards?: number) {
  const res = await fetch(`${API_BASE}/admin/ingestion/loop/start`, {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify({ intervalMinutes, electionId, maxWards }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Failed to start live loop extraction');
  }
  return res.json();
}

export async function pauseLiveLoopExtraction() {
  const res = await fetch(`${API_BASE}/admin/ingestion/loop/pause`, {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify({}),
  });
  if (!res.ok) throw new Error('Failed to pause live loop extraction');
  return res.json();
}

export async function stopLiveLoopExtraction() {
  const res = await fetch(`${API_BASE}/admin/ingestion/loop/stop`, {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify({}),
  });
  if (!res.ok) throw new Error('Failed to stop live loop extraction');
  return res.json();
}

export async function triggerLoopExtractionNow() {
  const res = await fetch(`${API_BASE}/admin/ingestion/loop/trigger-now`, {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify({}),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Failed to trigger loop extraction cycle');
  }
  return res.json();
}

// Database Backup, Snapshot & Disaster Recovery
export function getDatabaseBackupUrl() {
  return `${API_BASE}/admin/data/backup`;
}

export async function fetchStorageStatus() {
  const res = await fetch(`${API_BASE}/admin/data/storage-status`, {
    headers: getAuthHeaders(),
  });
  if (!res.ok) throw new Error('Failed to fetch storage status');
  return res.json();
}

export async function restoreDatabaseSnapshot(snapshotPayload: any) {
  const res = await fetch(`${API_BASE}/admin/data/restore`, {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify({ snapshot: snapshotPayload }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Failed to restore database from snapshot');
  }
  return res.json();
}

// ==========================================
// Multilingual AI Voice Assistant Endpoints
// ==========================================

export type VoiceLanguageCode = 'auto' | 'en' | 'pcm' | 'ha' | 'ig' | 'yo';

export interface VoiceQueryPayload {
  text?: string;
  audioBase64?: string;
  mimeType?: string;
  preferredLanguage?: VoiceLanguageCode;
  electionId?: string;
  sessionId?: string;
  synthesizeAudio?: boolean;
  selectedLocationContext?: {
    stateCode?: string;
    stateName?: string;
    lgaCode?: string;
    lgaName?: string;
    wardCode?: string;
    wardName?: string;
    pollingUnitCode?: string;
    pollingUnitName?: string;
  };
  gpsCoordinates?: {
    latitude: number;
    longitude: number;
  };
}

export async function fetchVoiceAssistantConfig() {
  const res = await fetch(`${API_BASE}/voice-assistant/config`);
  if (!res.ok) throw new Error('Failed to load voice assistant configuration');
  return res.json();
}

export async function sendVoiceAssistantQuery(payload: VoiceQueryPayload) {
  const res = await fetch(`${API_BASE}/voice-assistant/query`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Voice assistant request failed');
  }
  return res.json();
}

export async function synthesizeVoiceAssistantSpeech(text: string, language: string) {
  const res = await fetch(`${API_BASE}/voice-assistant/tts`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, language }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Speech generation failed');
  }
  return res.json();
}

export async function clearVoiceAssistantSession(sessionId?: string) {
  const res = await fetch(`${API_BASE}/voice-assistant/session/clear`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sessionId }),
  });
  if (!res.ok) throw new Error('Failed to clear voice session');
  return res.json();
}
