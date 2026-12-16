<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { RefreshCw, Scale } from '@lucide/vue';
import { ApiError, adminApi } from '@/lib/api';
import { formatKoboToNgn, formatWeiToVery, newIdempotencyKey } from '@/lib/formatters';
import { useStaffAuthStore } from '@/stores/staffAuth';

interface ExceptionRow {
  id: number;
  order_id: number | null;
  tx_hash: string;
  from_address: string | null;
  amount_wei: string;
  status: string;
  exception_reason: string | null;
  blockchain_transaction?: { confirmations?: number; block_number?: number | null } | null;
}

interface ReleaseRow {
  id: number;
  order_id: number;
  destination_address: string;
  net_amount_wei: string;
  status: string;
  requires_dual_approval: boolean;
  tx_hash: string | null;
  order?: { reference: string; status: string } | null;
}

interface RefundRow {
  id: number;
  order_id: number;
  destination_address: string;
  amount_wei: string;
  status: string;
  reason: string;
  requires_dual_approval: boolean;
  order?: { reference: string } | null;
}

interface DisputeRow {
  id: number;
  order_id: number;
  reason_code: string;
  description: string;
  status: string;
  order?: { reference: string; fiat_amount_kobo: number } | null;
}

interface Paginated<T> {
  data: T[];
  current_page: number;
  last_page: number;
}

const auth = useStaffAuthStore();
const loading = ref(true);
const busy = ref(false);
const errorMsg = ref('');
const successMsg = ref('');

const exceptions = ref<ExceptionRow[]>([]);
const exPage = ref(1);
const exLastPage = ref(1);

const releases = ref<ReleaseRow[]>([]);
const relPage = ref(1);
const relLastPage = ref(1);

const refunds = ref<RefundRow[]>([]);
const refPage = ref(1);
const refLastPage = ref(1);

const disputes = ref<DisputeRow[]>([]);
const dispPage = ref(1);
const dispLastPage = ref(1);

const reconcileSummary = ref<Record<string, unknown> | null>(null);
const resolveNotes = ref<Record<number, string>>({});
const disputeNotes = ref<Record<number, string>>({});

const canViewExceptions = computed(() => auth.hasRole(['finance_operator', 'dispute_officer', 'compliance_officer', 'admin', 'super_admin']));
const canViewTransfers = computed(() => auth.hasRole(['finance_operator', 'dispute_officer', 'risk_officer', 'admin', 'super_admin']));
const canViewDisputes = computed(() => auth.hasRole(['dispute_officer', 'support_agent', 'compliance_officer', 'admin', 'super_admin']));
const canReconcile = computed(() => auth.hasRole(['finance_operator', 'risk_officer', 'admin', 'super_admin']));
const canApprove = computed(() => auth.hasRole(['finance_operator', 'admin', 'super_admin']));
const canRefund = computed(() => auth.hasRole(['dispute_officer', 'finance_operator', 'admin', 'super_admin']));
const canEscalateDispute = computed(() => auth.hasRole(['dispute_officer', 'admin', 'super_admin']));

async function loadAll(): Promise<void> {
  errorMsg.value = '';
  try {
    const [ex, rel, refRes, disp] = await Promise.all([
      canViewExceptions.value
        ? adminApi<Paginated<ExceptionRow>>(`/admin/escrow/exceptions?page=${exPage.value}`)
        : Promise.resolve({ data: [], current_page: 1, last_page: 1 }),
      canViewTransfers.value
        ? adminApi<Paginated<ReleaseRow>>(`/admin/escrow/releases?page=${relPage.value}`)
        : Promise.resolve({ data: [], current_page: 1, last_page: 1 }),
      canViewTransfers.value
        ? adminApi<Paginated<RefundRow>>(`/admin/escrow/refunds?page=${refPage.value}`)
        : Promise.resolve({ data: [], current_page: 1, last_page: 1 }),
      canViewDisputes.value
        ? adminApi<Paginated<DisputeRow>>(`/admin/disputes?page=${dispPage.value}`)
        : Promise.resolve({ data: [], current_page: 1, last_page: 1 }),
    ]);
    exceptions.value = ex.data ?? [];
    exPage.value = ex.current_page ?? 1;
    exLastPage.value = ex.last_page ?? 1;

    releases.value = rel.data ?? [];
    relPage.value = rel.current_page ?? 1;
    relLastPage.value = rel.last_page ?? 1;

    refunds.value = refRes.data ?? [];
    refPage.value = refRes.current_page ?? 1;
    refLastPage.value = refRes.last_page ?? 1;

    disputes.value = disp.data ?? [];
    dispPage.value = disp.current_page ?? 1;
    dispLastPage.value = disp.last_page ?? 1;
  } catch (err) {
    errorMsg.value = err instanceof ApiError ? err.firstDetail() : 'Unable to load escrow queues.';
  } finally {
    loading.value = false;
  }
}

async function runReconcile(): Promise<void> {
  errorMsg.value = '';
  busy.value = true;
  try {
    reconcileSummary.value = await adminApi<Record<string, unknown>>('/admin/escrow/reconcile', { method: 'POST' });
    successMsg.value = 'Escrow ledger reconciliation completed.';
  } catch (err) {
    errorMsg.value = err instanceof ApiError ? err.firstDetail() : 'Escrow reconciliation failed.';
  } finally {
    busy.value = false;
  }
}

async function resolveException(id: number, resolution: 'rejected' | 'refunded'): Promise<void> {
  errorMsg.value = '';
  successMsg.value = '';
  busy.value = true;
  try {
    await adminApi(`/admin/escrow/exceptions/${id}/resolve`, {
      method: 'POST',
      body: { resolution, notes: (resolveNotes.value[id] || '').trim() },
    });
    successMsg.value = `Exception #${id} resolved as ${resolution}.`;
    await loadAll();
  } catch (err) {
    errorMsg.value = err instanceof ApiError ? err.firstDetail() : 'Exception resolution failed.';
  } finally {
    busy.value = false;
  }
}

async function initiateRefund(depositId: number): Promise<void> {
  errorMsg.value = '';
  successMsg.value = '';
  busy.value = true;
  try {
    await adminApi(`/admin/escrow/deposits/${depositId}/refund`, {
      method: 'POST',
      idempotencyKey: newIdempotencyKey('adm_ref'),
      body: {
        reason: (resolveNotes.value[depositId] || 'Staff-initiated exception refund').trim(),
        deduct_gas: true,
      },
    });
    successMsg.value = `Refund initiated for deposit #${depositId}.`;
    await loadAll();
  } catch (err) {
    errorMsg.value = err instanceof ApiError ? err.firstDetail() : 'Refund initiation failed.';
  } finally {
    busy.value = false;
  }
}

async function approveRelease(releaseId: number): Promise<void> {
  errorMsg.value = '';
  busy.value = true;
  try {
    await adminApi(`/admin/escrow/releases/${releaseId}/approve`, { method: 'POST' });
    successMsg.value = `Escrow release #${releaseId} approved.`;
    await loadAll();
  } catch (err) {
    errorMsg.value = err instanceof ApiError ? err.firstDetail() : 'Release approval failed.';
  } finally {
    busy.value = false;
  }
}

async function approveRefund(refundId: number): Promise<void> {
  errorMsg.value = '';
  busy.value = true;
  try {
    await adminApi(`/admin/escrow/refunds/${refundId}/approve`, { method: 'POST' });
    successMsg.value = `Escrow refund #${refundId} approved.`;
    await loadAll();
  } catch (err) {
    errorMsg.value = err instanceof ApiError ? err.firstDetail() : 'Refund approval failed.';
  } finally {
    busy.value = false;
  }
}

async function escalateDispute(disputeId: number): Promise<void> {
  errorMsg.value = '';
  busy.value = true;
  try {
    await adminApi(`/admin/disputes/${disputeId}/escalate`, {
      method: 'POST',
      body: { note: (disputeNotes.value[disputeId] || '').trim() },
    });
    successMsg.value = `Dispute #${disputeId} escalated.`;
    await loadAll();
  } catch (err) {
    errorMsg.value = err instanceof ApiError ? err.firstDetail() : 'Dispute escalation failed.';
  } finally {
    busy.value = false;
  }
}

onMounted(loadAll);
</script>

<template>
  <div class="stack">
    <div v-if="errorMsg" class="alert alert-error">{{ errorMsg }}</div>
    <div v-if="successMsg" class="alert alert-success">{{ successMsg }}</div>

    <div class="glass-card row-between">
      <div>
        <h1 class="section-title" style="display: flex; align-items: center; gap: 0.45rem;">
          <Scale :size="19" color="#34d399" /> Escrow Exceptions, Dual-Approval &amp; Disputes
        </h1>
        <p class="small muted" style="margin: 0;">Shared escrow reconciliation, high-value approvals, and dispute escalations.</p>
      </div>
      <button v-if="canReconcile" type="button" class="btn btn-primary btn-sm" :disabled="busy" @click="runReconcile">
        <RefreshCw :size="14" /> Reconcile Shared Escrow
      </button>
    </div>

    <pre v-if="reconcileSummary" class="glass-card mono small" style="overflow-x: auto;">{{ JSON.stringify(reconcileSummary, null, 2) }}</pre>

    <div v-if="loading" class="glass-card stack">
      <div class="skeleton skeleton-stat" />
      <div class="skeleton skeleton-line" />
    </div>

    <template v-else>
      <section v-if="canViewExceptions" class="glass-card stack">
        <h2 class="section-title">Escrow Exception Queue ({{ exceptions.length }})</h2>
        <div v-if="exceptions.length === 0" class="small muted">No unattributed or mismatched deposits.</div>
        <div v-for="ex in exceptions" :key="ex.id" class="row-card stack" style="gap: 0.5rem;">
          <div class="row-between">
            <span class="mono">Deposit #{{ ex.id }} • {{ formatWeiToVery(ex.amount_wei) }} VERY</span>
            <span class="pill pill-rose">{{ ex.status }}</span>
          </div>
          <div class="small muted mono" style="overflow-wrap: anywhere;">
            tx: {{ ex.tx_hash }} • from: {{ ex.from_address ?? 'unknown' }}
            <template v-if="ex.blockchain_transaction?.confirmations !== undefined">
              • conf: {{ ex.blockchain_transaction.confirmations }}
            </template>
          </div>
          <div v-if="ex.exception_reason" class="small muted">{{ ex.exception_reason }}</div>
          <div style="display: flex; gap: 0.45rem; flex-wrap: wrap;">
            <input v-model="resolveNotes[ex.id]" class="input" placeholder="Resolution / refund reason (min 5 chars)" style="flex: 1 1 220px;" />
            <button type="button" class="btn btn-secondary btn-sm" :disabled="busy" @click="resolveException(ex.id, 'rejected')">Mark Rejected</button>
            <button type="button" class="btn btn-secondary btn-sm" :disabled="busy" @click="resolveException(ex.id, 'refunded')">Mark Refunded</button>
            <button v-if="canRefund" type="button" class="btn btn-amber btn-sm" :disabled="busy" @click="initiateRefund(ex.id)">Execute Refund</button>
          </div>
        </div>
        <div v-if="exLastPage > 1" class="row-between small muted">
          <span>Page {{ exPage }} of {{ exLastPage }}</span>
          <div style="display: flex; gap: 0.4rem;">
            <button type="button" class="btn btn-secondary btn-sm" :disabled="exPage <= 1" @click="exPage--; loadAll()">Prev</button>
            <button type="button" class="btn btn-secondary btn-sm" :disabled="exPage >= exLastPage" @click="exPage++; loadAll()">Next</button>
          </div>
        </div>
      </section>

      <div v-if="canViewTransfers" class="grid-2">
        <section class="glass-card stack">
          <h2 class="section-title">Escrow Releases ({{ releases.length }})</h2>
          <div v-if="releases.length === 0" class="small muted">No escrow releases queued.</div>
          <div v-for="r in releases" :key="r.id" class="row-card row-between">
            <div>
              <div class="mono">Release #{{ r.id }} • {{ r.order?.reference ?? `Order #${r.order_id}` }}</div>
              <div class="small muted mono">{{ formatWeiToVery(r.net_amount_wei) }} VERY • {{ r.status }}</div>
            </div>
            <button
              v-if="r.status === 'pending_approval' && canApprove"
              type="button"
              class="btn btn-primary btn-sm"
              :disabled="busy"
              @click="approveRelease(r.id)"
            >
              Approve
            </button>
          </div>
          <div v-if="relLastPage > 1" class="row-between small muted">
            <span>Page {{ relPage }} of {{ relLastPage }}</span>
            <div style="display: flex; gap: 0.4rem;">
              <button type="button" class="btn btn-secondary btn-sm" :disabled="relPage <= 1" @click="relPage--; loadAll()">Prev</button>
              <button type="button" class="btn btn-secondary btn-sm" :disabled="relPage >= relLastPage" @click="relPage++; loadAll()">Next</button>
            </div>
          </div>
        </section>

        <section class="glass-card stack">
          <h2 class="section-title">Escrow Refunds ({{ refunds.length }})</h2>
          <div v-if="refunds.length === 0" class="small muted">No escrow refunds queued.</div>
          <div v-for="rf in refunds" :key="rf.id" class="row-card row-between">
            <div>
              <div class="mono">Refund #{{ rf.id }} • {{ rf.order?.reference ?? `Order #${rf.order_id}` }}</div>
              <div class="small muted mono">{{ formatWeiToVery(rf.amount_wei) }} VERY • {{ rf.status }}</div>
            </div>
            <button
              v-if="rf.status === 'pending_approval' && canApprove"
              type="button"
              class="btn btn-primary btn-sm"
              :disabled="busy"
              @click="approveRefund(rf.id)"
            >
              Approve
            </button>
          </div>
          <div v-if="refLastPage > 1" class="row-between small muted">
            <span>Page {{ refPage }} of {{ refLastPage }}</span>
            <div style="display: flex; gap: 0.4rem;">
              <button type="button" class="btn btn-secondary btn-sm" :disabled="refPage <= 1" @click="refPage--; loadAll()">Prev</button>
              <button type="button" class="btn btn-secondary btn-sm" :disabled="refPage >= refLastPage" @click="refPage++; loadAll()">Next</button>
            </div>
          </div>
        </section>
      </div>

      <section v-if="canViewDisputes" class="glass-card stack">
        <h2 class="section-title">P2P Trade Disputes ({{ disputes.length }})</h2>
        <div v-if="disputes.length === 0" class="small muted">No disputes opened.</div>
        <div v-for="d in disputes" :key="d.id" class="row-card stack" style="gap: 0.45rem;">
          <div class="row-between">
            <strong>Dispute #{{ d.id }} • {{ d.order?.reference ?? `Order #${d.order_id}` }}</strong>
            <span class="pill pill-amber">{{ d.status }} • {{ d.reason_code }}</span>
          </div>
          <div class="small muted">{{ d.description }} — {{ d.order ? formatKoboToNgn(d.order.fiat_amount_kobo) : '' }}</div>
          <div v-if="canEscalateDispute && d.status !== 'escalated' && d.status !== 'resolved'" style="display: flex; gap: 0.45rem; flex-wrap: wrap;">
            <input v-model="disputeNotes[d.id]" class="input" placeholder="Escalation note (min 5 chars)" style="flex: 1 1 220px;" />
            <button type="button" class="btn btn-amber btn-sm" :disabled="busy" @click="escalateDispute(d.id)">Escalate</button>
          </div>
        </div>
        <div v-if="dispLastPage > 1" class="row-between small muted">
          <span>Page {{ dispPage }} of {{ dispLastPage }}</span>
          <div style="display: flex; gap: 0.4rem;">
            <button type="button" class="btn btn-secondary btn-sm" :disabled="dispPage <= 1" @click="dispPage--; loadAll()">Prev</button>
            <button type="button" class="btn btn-secondary btn-sm" :disabled="dispPage >= dispLastPage" @click="dispPage++; loadAll()">Next</button>
          </div>
        </div>
      </section>
    </template>
  </div>
</template>

<style scoped>
.row-card {
  padding: 0.8rem;
  border-radius: 14px;
  border: 1px solid var(--border-subtle);
  background: rgba(7, 11, 18, 0.65);
}
</style>
