<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { RefreshCw, Scale } from '@lucide/vue';
import { ApiError, adminApi } from '@/lib/api';
import { formatKoboToNgn, formatWeiToVery, newIdempotencyKey } from '@/lib/formatters';

interface ExceptionRow {
  id: number;
  order_id: number | null;
  tx_hash: string;
  from_address: string | null;
  amount_wei: string;
  status: string;
  exception_reason: string | null;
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

const loading = ref(true);
const busy = ref(false);
const errorMsg = ref('');
const successMsg = ref('');

const exceptions = ref<ExceptionRow[]>([]);
const releases = ref<ReleaseRow[]>([]);
const refunds = ref<RefundRow[]>([]);
const disputes = ref<DisputeRow[]>([]);
const reconcileSummary = ref<Record<string, unknown> | null>(null);

const resolveNotes = ref<Record<number, string>>({});
const disputeNotes = ref<Record<number, string>>({});

async function loadAll(): Promise<void> {
  errorMsg.value = '';
  try {
    const [ex, rel, refRes, disp] = await Promise.all([
      adminApi<{ data: ExceptionRow[] }>('/admin/escrow/exceptions').catch(() => ({ data: [] as ExceptionRow[] })),
      adminApi<{ data: ReleaseRow[] }>('/admin/escrow/releases').catch(() => ({ data: [] as ReleaseRow[] })),
      adminApi<{ data: RefundRow[] }>('/admin/escrow/refunds').catch(() => ({ data: [] as RefundRow[] })),
      adminApi<{ data: DisputeRow[] }>('/admin/disputes').catch(() => ({ data: [] as DisputeRow[] })),
    ]);
    exceptions.value = ex.data ?? [];
    releases.value = rel.data ?? [];
    refunds.value = refRes.data ?? [];
    disputes.value = disp.data ?? [];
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
      <button type="button" class="btn btn-primary btn-sm" :disabled="busy" @click="runReconcile">
        <RefreshCw :size="14" /> Reconcile Shared Escrow
      </button>
    </div>

    <pre v-if="reconcileSummary" class="glass-card mono small" style="overflow-x: auto;">{{ JSON.stringify(reconcileSummary, null, 2) }}</pre>

    <div v-if="loading" class="glass-card stack">
      <div class="skeleton skeleton-stat" />
      <div class="skeleton skeleton-line" />
    </div>

    <template v-else>
      <!-- Exception Deposits -->
      <section class="glass-card stack">
        <h2 class="section-title">Escrow Exception Queue ({{ exceptions.length }})</h2>
        <div v-if="exceptions.length === 0" class="small muted">No unattributed or mismatched deposits.</div>
        <div v-for="ex in exceptions" :key="ex.id" class="row-card stack" style="gap: 0.5rem;">
          <div class="row-between">
            <span class="mono">Deposit #{{ ex.id }} • {{ formatWeiToVery(ex.amount_wei) }} VERY</span>
            <span class="pill pill-rose">{{ ex.status }}</span>
          </div>
          <div class="small muted mono" style="overflow-wrap: anywhere;">
            tx: {{ ex.tx_hash }} • from: {{ ex.from_address ?? 'unknown' }}
          </div>
          <div v-if="ex.exception_reason" class="small muted">{{ ex.exception_reason }}</div>
          <div style="display: flex; gap: 0.45rem; flex-wrap: wrap;">
            <input v-model="resolveNotes[ex.id]" class="input" placeholder="Resolution / refund reason (min 5 chars)" style="flex: 1 1 220px;" />
            <button type="button" class="btn btn-secondary btn-sm" :disabled="busy" @click="resolveException(ex.id, 'rejected')">Mark Rejected</button>
            <button type="button" class="btn btn-amber btn-sm" :disabled="busy" @click="initiateRefund(ex.id)">Initiate Refund</button>
          </div>
        </div>
      </section>

      <!-- Releases & Refunds -->
      <div class="grid-2">
        <section class="glass-card stack">
          <h2 class="section-title">Escrow Releases ({{ releases.length }})</h2>
          <div v-if="releases.length === 0" class="small muted">No escrow releases queued.</div>
          <div v-for="r in releases" :key="r.id" class="row-card row-between">
            <div>
              <div class="mono">Release #{{ r.id }} • {{ r.order?.reference ?? `Order #${r.order_id}` }}</div>
              <div class="small muted mono">{{ formatWeiToVery(r.net_amount_wei) }} VERY • {{ r.status }}</div>
            </div>
            <button
              v-if="r.status === 'pending_approval'"
              type="button"
              class="btn btn-primary btn-sm"
              :disabled="busy"
              @click="approveRelease(r.id)"
            >
              Approve
            </button>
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
              v-if="rf.status === 'pending_approval'"
              type="button"
              class="btn btn-primary btn-sm"
              :disabled="busy"
              @click="approveRefund(rf.id)"
            >
              Approve
            </button>
          </div>
        </section>
      </div>

      <!-- Disputes -->
      <section class="glass-card stack">
        <h2 class="section-title">P2P Trade Disputes ({{ disputes.length }})</h2>
        <div v-if="disputes.length === 0" class="small muted">No disputes opened.</div>
        <div v-for="d in disputes" :key="d.id" class="row-card stack" style="gap: 0.45rem;">
          <div class="row-between">
            <strong>Dispute #{{ d.id }} • {{ d.order?.reference ?? `Order #${d.order_id}` }}</strong>
            <span class="pill pill-amber">{{ d.status }} • {{ d.reason_code }}</span>
          </div>
          <div class="small muted">{{ d.description }} — {{ d.order ? formatKoboToNgn(d.order.fiat_amount_kobo) : '' }}</div>
          <div v-if="d.status !== 'escalated' && d.status !== 'resolved'" style="display: flex; gap: 0.45rem; flex-wrap: wrap;">
            <input v-model="disputeNotes[d.id]" class="input" placeholder="Escalation note (min 5 chars)" style="flex: 1 1 220px;" />
            <button type="button" class="btn btn-amber btn-sm" :disabled="busy" @click="escalateDispute(d.id)">Escalate</button>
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
