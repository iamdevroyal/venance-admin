<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { RefreshCw, Save, Settings, SlidersHorizontal } from '@lucide/vue';
import { ApiError, adminApi } from '@/lib/api';
import { formatIsoDate } from '@/lib/formatters';
import { useStaffAuthStore } from '@/stores/staffAuth';

interface SystemSettingItem {
  key: string;
  value: string;
  value_type: 'boolean' | 'integer' | 'string';
  description: string | null;
  updated_at: string | null;
}

interface RuntimeInfo {
  app_env: string;
  otp_driver: string;
  otp_enabled: boolean;
  termii_configured: boolean;
  bank_resolver_driver: string;
  payment_gateway_driver: string;
  paystack_configured: boolean;
  verychain_chain_id: number;
  escrow_shared_address: string;
  earn_pool_address: string;
  collateral_vault_address: string;
}

const auth = useStaffAuthStore();
const loading = ref(true);
const busy = ref(false);
const errorMsg = ref('');
const successMsg = ref('');

const settings = ref<SystemSettingItem[]>([]);
const originalValues = ref<Record<string, string>>({});
const runtime = ref<RuntimeInfo | null>(null);
const filterQuery = ref('');
const saveReason = ref('');

const customKey = ref('');
const customType = ref<'string' | 'boolean' | 'integer'>('string');
const customValue = ref('');
const customDesc = ref('');
const customReason = ref('');

const canEdit = computed(() => auth.hasRole(['admin', 'super_admin']));

const filteredSettings = computed(() => {
  const q = filterQuery.value.trim().toLowerCase();
  if (!q) return settings.value;
  return settings.value.filter(
    (s) =>
      s.key.toLowerCase().includes(q) ||
      (s.description ?? '').toLowerCase().includes(q),
  );
});

const modifiedSettings = computed(() =>
  settings.value.filter((s) => (originalValues.value[s.key] ?? '') !== String(s.value)),
);

async function loadSettings(): Promise<void> {
  errorMsg.value = '';
  loading.value = true;
  try {
    const res = await adminApi<{ settings: SystemSettingItem[]; runtime: RuntimeInfo }>('/admin/settings');
    settings.value = (res.settings ?? []).map((item) => ({ ...item, value: String(item.value ?? '') }));
    const snap: Record<string, string> = {};
    for (const item of settings.value) {
      snap[item.key] = item.value;
    }
    originalValues.value = snap;
    runtime.value = res.runtime ?? null;
  } catch (err) {
    errorMsg.value = err instanceof ApiError ? err.firstDetail() : 'Unable to load system settings.';
  } finally {
    loading.value = false;
  }
}

function toggleBool(item: SystemSettingItem, checked: boolean): void {
  item.value = checked ? 'true' : 'false';
}

async function saveModified(): Promise<void> {
  if (modifiedSettings.value.length === 0) return;
  errorMsg.value = '';
  successMsg.value = '';
  busy.value = true;
  try {
    await adminApi('/admin/settings', {
      method: 'PATCH',
      body: {
        settings: modifiedSettings.value.map((s) => ({
          key: s.key,
          value: String(s.value),
          value_type: s.value_type,
        })),
        reason: saveReason.value.trim(),
      },
    });
    saveReason.value = '';
    successMsg.value = 'Platform settings saved and audited.';
    await loadSettings();
  } catch (err) {
    errorMsg.value = err instanceof ApiError ? err.firstDetail() : 'Failed to update platform settings.';
  } finally {
    busy.value = false;
  }
}

async function upsertCustomSetting(): Promise<void> {
  errorMsg.value = '';
  successMsg.value = '';
  busy.value = true;
  try {
    await adminApi('/admin/settings', {
      method: 'PATCH',
      body: {
        settings: [
          {
            key: customKey.value.trim().toLowerCase(),
            value: customValue.value.trim(),
            value_type: customType.value,
            description: customDesc.value.trim() || null,
          },
        ],
        reason: customReason.value.trim(),
      },
    });
    customKey.value = '';
    customValue.value = '';
    customDesc.value = '';
    customReason.value = '';
    successMsg.value = 'Custom system setting saved.';
    await loadSettings();
  } catch (err) {
    errorMsg.value = err instanceof ApiError ? err.firstDetail() : 'Unable to save setting.';
  } finally {
    busy.value = false;
  }
}

onMounted(loadSettings);
</script>

<template>
  <div class="stack">
    <div v-if="errorMsg" class="alert alert-error">{{ errorMsg }}</div>
    <div v-if="successMsg" class="alert alert-success">{{ successMsg }}</div>

    <div class="glass-card row-between">
      <div>
        <h1 class="section-title" style="display: flex; align-items: center; gap: 0.45rem;">
          <Settings :size="19" color="#22d3ee" /> Platform Configuration &amp; Settings
        </h1>
        <p class="small muted" style="margin: 0;">
          Live database settings (`system_settings`) with mandatory staff audit logging.
        </p>
      </div>
      <button type="button" class="btn btn-secondary btn-sm" :disabled="loading" @click="loadSettings">
        <RefreshCw :size="14" /> Refresh
      </button>
    </div>

    <div v-if="loading" class="glass-card stack">
      <div class="skeleton skeleton-stat" />
      <div class="skeleton skeleton-line" />
    </div>

    <template v-else>
      <!-- Runtime Drivers & Custody Summary -->
      <section v-if="runtime" class="glass-card stack">
        <h2 class="section-title" style="display: flex; align-items: center; gap: 0.45rem;">
          <SlidersHorizontal :size="17" color="#34d399" /> Runtime Integrations &amp; Custody Addresses
        </h2>
        <div class="grid-4 small">
          <div class="row-card stack" style="gap: 0.25rem;">
            <span class="muted">Environment &amp; Chain</span>
            <strong class="mono">{{ runtime.app_env }} • Chain {{ runtime.verychain_chain_id }}</strong>
          </div>
          <div class="row-card stack" style="gap: 0.25rem;">
            <span class="muted">SMS OTP Provider</span>
            <strong class="mono">{{ runtime.otp_driver }} ({{ runtime.otp_enabled ? 'active' : 'off' }})</strong>
          </div>
          <div class="row-card stack" style="gap: 0.25rem;">
            <span class="muted">Bank &amp; NGN Gateway</span>
            <strong class="mono">{{ runtime.bank_resolver_driver }} / {{ runtime.payment_gateway_driver }}</strong>
          </div>
          <div class="row-card stack" style="gap: 0.25rem;">
            <span class="muted">API Keys Loaded</span>
            <strong class="mono">
              Paystack: {{ runtime.paystack_configured ? 'Yes' : 'No' }} • Termii: {{ runtime.termii_configured ? 'Yes' : 'No' }}
            </strong>
          </div>
        </div>
        <div class="grid-3 small">
          <div class="row-card stack" style="gap: 0.2rem;">
            <span class="muted">P2P Shared Escrow</span>
            <span class="mono" style="overflow-wrap: anywhere;">{{ runtime.escrow_shared_address }}</span>
          </div>
          <div class="row-card stack" style="gap: 0.2rem;">
            <span class="muted">Segregated Earn Pool</span>
            <span class="mono" style="overflow-wrap: anywhere;">{{ runtime.earn_pool_address }}</span>
          </div>
          <div class="row-card stack" style="gap: 0.2rem;">
            <span class="muted">Segregated Loan Vault</span>
            <span class="mono" style="overflow-wrap: anywhere;">{{ runtime.collateral_vault_address }}</span>
          </div>
        </div>
      </section>

      <!-- All System Settings -->
      <section class="glass-card stack">
        <div class="row-between">
          <h2 class="section-title">System Settings ({{ filteredSettings.length }})</h2>
          <input
            v-model="filterQuery"
            class="input"
            placeholder="Filter keys or descriptions..."
            style="max-width: 280px;"
          />
        </div>

        <form v-if="canEdit && modifiedSettings.length > 0" class="save-bar" @submit.prevent="saveModified">
          <span class="pill pill-amber">{{ modifiedSettings.length }} unsaved change(s)</span>
          <input
            v-model="saveReason"
            class="input"
            minlength="5"
            placeholder="Audit reason for change (min 5 chars)"
            required
            style="flex: 1 1 220px;"
          />
          <button type="submit" class="btn btn-primary btn-sm" :disabled="busy">
            <Save :size="14" /> Save Changes
          </button>
        </form>

        <div class="stack" style="gap: 0.65rem;">
          <div v-for="s in filteredSettings" :key="s.key" class="row-card stack" style="gap: 0.45rem;">
            <div class="row-between">
              <div>
                <span class="mono" style="font-weight: 700;">{{ s.key }}</span>
                <span class="pill pill-cyan" style="margin-left: 0.4rem;">{{ s.value_type }}</span>
                <span v-if="(originalValues[s.key] ?? '') !== s.value" class="pill pill-amber" style="margin-left: 0.35rem;">
                  modified
                </span>
              </div>
              <span v-if="s.updated_at" class="small muted">Updated {{ formatIsoDate(s.updated_at) }}</span>
            </div>

            <div v-if="s.description" class="small muted">{{ s.description }}</div>

            <div v-if="s.value_type === 'boolean'" style="display: flex; align-items: center; gap: 0.55rem;">
              <input
                :id="`cfg-${s.key}`"
                type="checkbox"
                :checked="s.value === 'true' || s.value === '1'"
                :disabled="!canEdit"
                @change="toggleBool(s, ($event.target as HTMLInputElement).checked)"
              />
              <label :for="`cfg-${s.key}`" class="mono small">
                {{ s.value === 'true' || s.value === '1' ? 'true (enabled)' : 'false (disabled)' }}
              </label>
            </div>
            <input
              v-else
              v-model="s.value"
              class="input mono"
              :inputmode="s.value_type === 'integer' ? 'numeric' : 'text'"
              :disabled="!canEdit"
            />
          </div>
        </div>
      </section>

      <!-- Upsert Custom Setting -->
      <section v-if="canEdit" class="glass-card stack">
        <h2 class="section-title">Add / Override System Setting Key</h2>
        <form class="stack" @submit.prevent="upsertCustomSetting">
          <div class="grid-3">
            <div class="field">
              <label>Setting Key (`snake_case`)</label>
              <input v-model="customKey" class="input mono" placeholder="e.g. otp_enabled" pattern="[a-z0-9_]+" required />
            </div>
            <div class="field">
              <label>Type</label>
              <select v-model="customType" class="select">
                <option value="string">string</option>
                <option value="boolean">boolean</option>
                <option value="integer">integer</option>
              </select>
            </div>
            <div class="field">
              <label>Value</label>
              <input v-model="customValue" class="input mono" placeholder="true / 4 / text" required />
            </div>
          </div>
          <div class="grid-2">
            <div class="field">
              <label>Description (optional)</label>
              <input v-model="customDesc" class="input" placeholder="What this setting controls" />
            </div>
            <div class="field">
              <label>Audit Reason (min 5 chars)</label>
              <input v-model="customReason" class="input" minlength="5" placeholder="Reason for setting update" required />
            </div>
          </div>
          <button type="submit" class="btn btn-secondary btn-sm" :disabled="busy">Apply Setting</button>
        </form>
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
  min-width: 0;
}

.save-bar {
  display: flex;
  align-items: center;
  gap: 0.6rem;
  flex-wrap: wrap;
  padding: 0.75rem;
  border-radius: 14px;
  border: 1px solid var(--accent-amber-border);
  background: var(--accent-amber-soft);
}
</style>
