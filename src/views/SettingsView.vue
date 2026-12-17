<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { RefreshCw, Save, Settings, SlidersHorizontal } from '@lucide/vue';
import { ApiError, adminApi } from '@/lib/api';
import { formatIsoDate } from '@/lib/formatters';
import { useStaffAuthStore } from '@/stores/staffAuth';

interface SystemSettingItem {
  key: string;
  category: string;
  label: string;
  value: string;
  value_type: 'boolean' | 'integer' | 'string';
  is_secret: boolean;
  has_value: boolean;
  masked_preview: string | null;
  options: string[] | null;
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
  store_provider_driver: string;
  verychain_chain_id: number;
  escrow_signer_mode: string;
  escrow_shared_address: string;
  earn_pool_address: string;
  collateral_vault_address: string;
}

const TAB_DEFS = [
  { id: 'all', label: 'All' },
  { id: 'custody', label: 'Custody & Escrow' },
  { id: 'p2p', label: 'P2P Marketplace' },
  { id: 'verychain', label: 'VeryChain & RPC' },
  { id: 'auth', label: 'Auth, OTP & Termii' },
  { id: 'payments', label: 'Payments & Paystack' },
  { id: 'store', label: 'Store & VAS' },
  { id: 'swaps', label: 'Swaps & Market' },
  { id: 'lending', label: 'Earn & Lending' },
  { id: 'system', label: 'System & Custom' },
] as const;

type TabId = (typeof TAB_DEFS)[number]['id'];

const auth = useStaffAuthStore();
const loading = ref(true);
const busy = ref(false);
const errorMsg = ref('');
const successMsg = ref('');

const activeTab = ref<TabId>('custody');
const settings = ref<SystemSettingItem[]>([]);
const originalValues = ref<Record<string, string>>({});
const clearSecrets = ref<Record<string, boolean>>({});
const runtime = ref<RuntimeInfo | null>(null);
const filterQuery = ref('');
const saveReason = ref('');

const customKey = ref('');
const customType = ref<'string' | 'boolean' | 'integer'>('string');
const customValue = ref('');
const customDesc = ref('');
const customReason = ref('');

const canEdit = computed(() => auth.hasRole(['admin', 'super_admin']));

function matchesTab(category: string, tab: TabId): boolean {
  if (tab === 'all') return true;
  if (tab === 'system') return category === 'system' || category === 'custom';
  return category === tab;
}

function tabCount(tab: TabId): number {
  return settings.value.filter((s) => matchesTab(s.category, tab)).length;
}

const filteredSettings = computed(() => {
  const q = filterQuery.value.trim().toLowerCase();
  return settings.value.filter((s) => {
    const inTab = q ? true : matchesTab(s.category, activeTab.value);
    if (!inTab) return false;
    if (!q) return true;
    return (
      s.key.toLowerCase().includes(q) ||
      s.label.toLowerCase().includes(q) ||
      (s.description ?? '').toLowerCase().includes(q)
    );
  });
});

const modifiedSettings = computed(() =>
  settings.value.filter((s) => {
    if (s.is_secret) {
      return Boolean(clearSecrets.value[s.key]) || String(s.value ?? '').trim() !== '';
    }
    return (originalValues.value[s.key] ?? '') !== String(s.value);
  }),
);

async function loadSettings(): Promise<void> {
  errorMsg.value = '';
  loading.value = true;
  try {
    const res = await adminApi<{ settings: SystemSettingItem[]; runtime: RuntimeInfo }>('/admin/settings');
    settings.value = (res.settings ?? []).map((item) => ({
      ...item,
      value: item.is_secret ? '' : String(item.value ?? ''),
    }));
    const snap: Record<string, string> = {};
    for (const item of settings.value) {
      snap[item.key] = item.value;
    }
    originalValues.value = snap;
    clearSecrets.value = {};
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

function isModified(s: SystemSettingItem): boolean {
  if (s.is_secret) {
    return Boolean(clearSecrets.value[s.key]) || String(s.value ?? '').trim() !== '';
  }
  return (originalValues.value[s.key] ?? '') !== s.value;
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
          value: s.is_secret && clearSecrets.value[s.key] ? '' : String(s.value),
          value_type: s.value_type,
          ...(s.is_secret && clearSecrets.value[s.key] ? { clear_secret: true } : {}),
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
          Live custody addresses, VeryChain RPC, external provider credentials, and feature gates.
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
          <SlidersHorizontal :size="17" color="#34d399" /> Active Runtime &amp; Custody Summary
        </h2>
        <div class="grid-4 small">
          <div class="row-card stack" style="gap: 0.25rem;">
            <span class="muted">Environment &amp; Chain</span>
            <strong class="mono">{{ runtime.app_env }} • Chain {{ runtime.verychain_chain_id }}</strong>
          </div>
          <div class="row-card stack" style="gap: 0.25rem;">
            <span class="muted">SMS OTP &amp; Escrow Mode</span>
            <strong class="mono">{{ runtime.otp_driver }} ({{ runtime.otp_enabled ? 'on' : 'off' }}) • {{ runtime.escrow_signer_mode }}</strong>
          </div>
          <div class="row-card stack" style="gap: 0.25rem;">
            <span class="muted">NGN &amp; Store Drivers</span>
            <strong class="mono">{{ runtime.bank_resolver_driver }} / {{ runtime.payment_gateway_driver }} / {{ runtime.store_provider_driver }}</strong>
          </div>
          <div class="row-card stack" style="gap: 0.25rem;">
            <span class="muted">Secrets Loaded</span>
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

      <!-- Categorized Switchable Tabs -->
      <section class="glass-card stack">
        <div class="row-between">
          <h2 class="section-title">Configuration Registry ({{ filteredSettings.length }})</h2>
          <input
            v-model="filterQuery"
            class="input"
            placeholder="Search across all config keys..."
            style="max-width: 280px;"
          />
        </div>

        <div class="tabs" style="width: 100%; overflow-x: auto;">
          <button
            v-for="t in TAB_DEFS"
            :key="t.id"
            type="button"
            class="tab-btn"
            :class="{ active: !filterQuery.trim() && activeTab === t.id }"
            @click="filterQuery = ''; activeTab = t.id"
          >
            {{ t.label }} ({{ tabCount(t.id) }})
          </button>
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
              <div style="display: flex; align-items: center; gap: 0.4rem; flex-wrap: wrap;">
                <strong>{{ s.label }}</strong>
                <span class="mono small muted">{{ s.key }}</span>
                <span class="pill pill-cyan">{{ s.value_type }}</span>
                <span v-if="s.is_secret" class="pill" :class="s.has_value ? 'pill-emerald' : 'pill-amber'">
                  {{ s.has_value ? `Secret Set (${s.masked_preview ?? '****'})` : 'Secret Unset' }}
                </span>
                <span v-if="isModified(s)" class="pill pill-amber">modified</span>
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
            <select
              v-else-if="s.options && s.options.length > 0"
              v-model="s.value"
              class="select mono"
              :disabled="!canEdit"
            >
              <option v-for="opt in s.options" :key="opt" :value="opt">{{ opt }}</option>
            </select>
            <div v-else-if="s.is_secret" style="display: flex; gap: 0.5rem; flex-wrap: wrap; align-items: center;">
              <input
                v-model="s.value"
                type="password"
                autocomplete="new-password"
                class="input mono"
                :placeholder="s.has_value ? 'Leave blank to keep existing encrypted secret' : 'Enter secret key to store encrypted'"
                :disabled="!canEdit || Boolean(clearSecrets[s.key])"
                style="flex: 1 1 260px;"
              />
              <label v-if="s.has_value && canEdit" class="small muted" style="display: flex; gap: 0.35rem; align-items: center;">
                <input v-model="clearSecrets[s.key]" type="checkbox" />
                <span>Clear saved secret</span>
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
        <h2 class="section-title">Add / Override Custom Setting Key</h2>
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
