// ──────────────────────────────────────────────────────────────────────────────
// lib/api/concierge-provider-config.ts
// Live, runtime-switchable provider/model for the Prod Assistant (Polina).
// Director 2026-07-05: pick Polina's LLM from a dropdown in studio Settings →
// Providers and have it take effect ON THE FLY (no .env edit + restart).
//
// Storage: app_config (scope='providers', key='concierge_provider') → jsonb
//   { provider, model }. Mirrors the established live-config pattern
//   (lib/api/eref-config.ts getEREFProvider + governance-mode upsert writer).
//
// Кто это ЧИТАЕТ: мост `scripts/mind-bridge.ts` при каждом ходе — с 09.08 ум живёт
// в headless-сессии харнеса, поэтому смена в списке действует со следующего хода без
// перезапуска. Веб-процесс своего ума не имеет; env-переменные остаются фолбэком для
// показа «что действует», когда выбор не задан.
// ──────────────────────────────────────────────────────────────────────────────

import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/supabase/types.gen';
import { type ConciergeProvider } from '@/lib/concierge/llm';

type Client = SupabaseClient<Database>;

const SCOPE = 'providers';
const KEY = 'concierge_provider';

export interface ConciergeProviderChoice {
  provider: ConciergeProvider;
  model: string;
}

export interface ConciergeProviderOption extends ConciergeProviderChoice {
  /** Stable id for the <option> value — `${provider}:${model}`. */
  id: string;
  display_name: string;
  /** Env key that must be present for this provider to actually work. */
  envKey: string;
}

// Only executable subscription harnesses belong here. The old API list survived
// the Ф6 deletion of its HTTP runners and let Settings promise models nobody ran.
// Catalog entry => real mind-bridge adapter is now a guarded invariant.
export const CONCIERGE_PROVIDER_CATALOG: ConciergeProviderOption[] = [
  // ── ХАРНЕС (то, чем Полина работает СЕЙЧАС) ───────────────────────────────
  // Ходы ведёт мост через `claude -p` по ПОДПИСКЕ: API-ключ в окружение хода не
  // передаётся вовсе. Модель называется АЛИАСОМ (`opus` / `sonnet`) — его
  // разворачивает подписка, поэтому смена поколения у провайдера не ломает
  // настройку. `envKey` тут пустой: ключа этот путь не требует по построению.
  { id: 'claude-code:opus', provider: 'claude-code', model: 'opus', display_name: 'Подписка · Opus (claude-opus-5, окно 1M)', envKey: '' },
  { id: 'claude-code:sonnet', provider: 'claude-code', model: 'sonnet', display_name: 'Подписка · Sonnet (claude-sonnet-5, окно 1M)', envKey: '' },
  { id: 'codex:gpt-5.6-sol', provider: 'codex', model: 'gpt-5.6-sol', display_name: 'Подписка OpenAI · Sol (frontier)', envKey: '' },
  { id: 'codex:gpt-5.6-terra', provider: 'codex', model: 'gpt-5.6-terra', display_name: 'Подписка OpenAI · Terra (balanced)', envKey: '' },
  { id: 'codex:gpt-5.6-luna', provider: 'codex', model: 'gpt-5.6-luna', display_name: 'Подписка OpenAI · Luna (cost)', envKey: '' },
];

export function conciergeOptionId(choice: ConciergeProviderChoice): string {
  return `${choice.provider}:${choice.model}`;
}

/** Validate persisted jsonb and migrate the three former OpenAI API rows in place. */
export function coerceConciergeProviderChoice(value: unknown): ConciergeProviderChoice | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as { provider?: unknown; model?: unknown };
  if (
    v.provider === 'openai' &&
    typeof v.model === 'string' &&
    ['gpt-5.6-sol', 'gpt-5.6-terra', 'gpt-5.6-luna'].includes(v.model)
  ) {
    return { provider: 'codex', model: v.model };
  }
  const match = CONCIERGE_PROVIDER_CATALOG.find(
    (o) => o.provider === v.provider && o.model === v.model,
  );
  return match ? { provider: match.provider, model: match.model } : null;
}

/**
 * Read the persisted override from app_config. Returns null when unset or invalid
 * (caller then falls back to the env default). Not cached — used by the settings
 * GET route. Мост читает выбор сам, своим кэшем.
 */
export async function getConciergeProviderOverride(
  supabase: Client,
): Promise<ConciergeProviderChoice | null> {
  const { data, error } = await supabase
    .from('app_config')
    .select('value')
    .eq('scope', SCOPE)
    .eq('key', KEY)
    .maybeSingle();
  if (error || !data) return null;
  return coerceConciergeProviderChoice((data as { value?: unknown }).value);
}

/** Persist the override (Director-only route). Validated against the catalog by the caller. */
export async function setConciergeProviderOverride(
  supabase: Client,
  choice: ConciergeProviderChoice,
): Promise<void> {
  const { error } = await supabase.from('app_config').upsert(
    {
      scope: SCOPE,
      key: KEY,
      value: choice as unknown as Database['public']['Tables']['app_config']['Row']['value'],
      source: 'ui_edit',
      synced_at: new Date().toISOString(),
    } as never,
    { onConflict: 'scope,key' },
  );
  if (error) {
    throw new Error(`concierge provider update failed: ${error.message}`);
  }
}
