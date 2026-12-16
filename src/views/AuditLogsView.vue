<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { ClipboardList, RefreshCw } from '@lucide/vue';
import { ApiError, adminApi } from '@/lib/api';
import { formatIsoDate } from '@/lib/formatters';

interface AuditRow {
  id: number;
  actor_type: string;
  actor_id: number | null;
  action: string;
  target_type: string;
  target_id: string | number | null;
  reason: string | null;
  ip_address: string | null;
  created_at: string;
}

const loading = ref(true);
const errorMsg = ref('');
const logs = ref<AuditRow[]>([]);
const page = ref(1);
const lastPage = ref(1);

async function loadLogs(nextPage = 1): Promise<void> {
  errorMsg.value = '';
  loading.value = true;
  try {
    const res = await adminApi<{ data: AuditRow[]; current_page: number; last_page: number }>(`/admin/audit-logs?page=${nextPage}`);
    logs.value = res.data ?? [];
    page.value = res.current_page ?? 1;
    lastPage.value = res.last_page ?? 1;
  } catch (err) {
    errorMsg.value = err instanceof ApiError ? err.firstDetail() : 'Unable to load audit logs.';
  } finally {
    loading.value = false;
  }
}

onMounted(() => loadLogs(1));
</script>

<template>
  <div class="stack">
    <div v-if="errorMsg" class="alert alert-error">{{ errorMsg }}</div>

    <div class="glass-card row-between">
      <h1 class="section-title" style="display: flex; align-items: center; gap: 0.45rem;">
        <ClipboardList :size="19" color="#22d3ee" /> Immutable Staff Audit Logs
      </h1>
      <button type="button" class="btn btn-secondary btn-sm" :disabled="loading" @click="loadLogs(page)">
        <RefreshCw :size="14" /> Refresh
      </button>
    </div>

    <section class="glass-card stack">
      <div v-if="loading" class="stack">
        <div class="skeleton skeleton-line" />
        <div class="skeleton skeleton-line" />
        <div class="skeleton skeleton-line" />
      </div>
      <template v-else>
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>ID</th>
                <th>Action</th>
                <th>Actor</th>
                <th>Target</th>
                <th>Reason</th>
                <th>Timestamp</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="l in logs" :key="l.id">
                <td class="mono">#{{ l.id }}</td>
                <td class="mono small">{{ l.action }}</td>
                <td class="small muted">{{ l.actor_type.split('\\').pop() }} #{{ l.actor_id }}</td>
                <td class="small muted mono">{{ l.target_type.split('\\').pop() }} #{{ l.target_id }}</td>
                <td class="small">{{ l.reason ?? '—' }}</td>
                <td class="small muted">{{ formatIsoDate(l.created_at) }}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <div class="row-between small muted">
          <span>Page {{ page }} of {{ lastPage }}</span>
          <div style="display: flex; gap: 0.4rem;">
            <button type="button" class="btn btn-secondary btn-sm" :disabled="page <= 1" @click="loadLogs(page - 1)">Prev</button>
            <button type="button" class="btn btn-secondary btn-sm" :disabled="page >= lastPage" @click="loadLogs(page + 1)">Next</button>
          </div>
        </div>
      </template>
    </section>
  </div>
</template>
