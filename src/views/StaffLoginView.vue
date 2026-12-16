<script setup lang="ts">
import { ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { Eye, EyeOff, KeyRound } from '@lucide/vue';
import { ApiError } from '@/lib/api';
import { useStaffAuthStore } from '@/stores/staffAuth';

const auth = useStaffAuthStore();
const route = useRoute();
const router = useRouter();

const email = ref('');
const password = ref('');
const totpCode = ref('');
const showPassword = ref(false);
const busy = ref(false);
const errorMsg = ref('');

async function handleSubmit(): Promise<void> {
  errorMsg.value = '';
  busy.value = true;
  try {
    await auth.login(email.value, password.value, totpCode.value);
    const raw = typeof route.query.redirect === 'string' ? route.query.redirect : '';
    const nextPath = raw.startsWith('/') && !raw.startsWith('//') ? raw : '/';
    await router.push(nextPath);
  } catch (err) {
    errorMsg.value = err instanceof ApiError ? err.firstDetail() : 'Staff authentication failed.';
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <div class="auth-wrap">
    <div class="auth-brand">
      <svg class="brand-mark" viewBox="0 0 64 64" fill="none" aria-hidden="true">
        <rect width="64" height="64" rx="16" fill="#0B131B" />
        <rect x="2" y="2" width="60" height="60" rx="14" stroke="#1E3448" stroke-width="2" />
        <path
          d="M18 19L32 47L46 19"
          stroke="#10B981"
          stroke-width="5.5"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
        <circle cx="32" cy="19" r="3.5" fill="#F59E0B" />
      </svg>
      <span style="font-weight: 800; font-size: 1.08rem;">Venance Admin</span>
    </div>

    <div class="glass-card stack">
      <div>
        <h1 style="margin: 0 0 0.2rem; font-size: 1.45rem;">Staff Sign In</h1>
        <p class="small muted" style="margin: 0;">Operations, compliance, disputes &amp; reconciliation console.</p>
      </div>

      <div v-if="errorMsg" class="alert alert-error">{{ errorMsg }}</div>

      <form class="stack" @submit.prevent="handleSubmit">
        <div class="field">
          <label for="staff-email">Staff Email</label>
          <input
            id="staff-email"
            v-model="email"
            type="email"
            class="input"
            placeholder="admin@venance.ng"
            required
          />
        </div>

        <div class="field">
          <label for="staff-pass">Password</label>
          <div class="pin-row">
            <input
              id="staff-pass"
              v-model="password"
              :type="showPassword ? 'text' : 'password'"
              class="input"
              placeholder="••••••••••••"
              required
            />
            <button type="button" class="btn btn-secondary btn-sm" @click="showPassword = !showPassword">
              <EyeOff v-if="showPassword" :size="15" />
              <Eye v-else :size="15" />
            </button>
          </div>
        </div>

        <div class="field">
          <label for="staff-totp">6-Digit Authenticator Code (If MFA enrolled)</label>
          <input
            id="staff-totp"
            v-model="totpCode"
            class="input mono"
            inputmode="numeric"
            maxlength="6"
            placeholder="123456"
          />
        </div>

        <button type="submit" class="btn btn-primary" :disabled="busy">
          <KeyRound :size="16" />
          <span>{{ busy ? 'Signing in...' : 'Sign In to Ops Console' }}</span>
        </button>
      </form>
    </div>
  </div>
</template>

<style scoped>
.auth-wrap {
  width: 100%;
  max-width: 440px;
  margin: 0 auto;
}

.auth-brand {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.55rem;
  margin-bottom: 1rem;
}

.brand-mark {
  width: 34px;
  height: 34px;
}

.pin-row {
  display: flex;
  gap: 0.5rem;
  align-items: stretch;
}
</style>
