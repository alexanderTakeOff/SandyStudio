// ──────────────────────────────────────────────────────────────────────────────
// components/settings/ProviderSettings.tsx
// Global-tier provider switching UI per provider_strategy.md §4.1.
//
// Per contract:
//   - Active provider dropdown (catalogued candidates)
//   - is_active toggle (greyed-out for inactive — discoverability per OQ3)
//   - Health badges:
//       ✓ env key set + adapter implemented      → real call possible
//       ⚠ env key missing                        → resolver auto-mock
//       🚧 adapter not yet implemented           → currently mock-only
//
// On change → optimistic UI → PUT /api/providers/assignments/[contract] →
// invalidate resolver cache. Audit row created server-side.
// ──────────────────────────────────────────────────────────────────────────────

'use client';

import useSWR from 'swr';
import { useState } from 'react';
import { CheckCircle2, AlertTriangle, Wrench, ToggleLeft, ToggleRight } from 'lucide-react';
import { Card, CardBody } from '@/components/ui/Card';
import { PeekHint } from '@/components/ui/PeekHint';
import { fetcher } from '@/lib/swr';
import { useWorkspaceScope } from '@/components/providers/WorkspaceScopeProvider';
import type { ProviderCandidate } from '@/lib/api/provider-catalog';

interface AssignmentRow {
  contract: string;
  active_provider_id: string;
  // Phase 4d series-overlay view (present when ?series_id= was passed):
  inherited_provider_id: string;
  override_provider_id: string | null;
  series_overridable: boolean;
  is_active: boolean;
  updated_at: string;
  notes: string | null;
  candidates: ProviderCandidate[];
  active_provider: ProviderCandidate | null;
  env_ok: boolean;
  effective_provider_id: string;
}

const CONTRACT_LABEL: Record<string, string> = {
  image: 'Image',
  video: 'Video',
  character_video: 'Character video',
  music: 'Music',
  sfx: 'SFX',
  storage: 'Storage',
  publish: 'Publish',
};

const CONTRACT_NOTE: Record<string, string> = {
  image: 'YouTube thumbnails, character variants, reference frames.',
  video: 'Establishing shots, backgrounds, abstract clips.',
  character_video: 'Shots containing approved characters (D-001).',
  music: 'Episode score, scene music.',
  sfx: 'Comedic sound effects, transitions, foley.',
  storage: 'Where binaries land. Drive in Phase 8 step 10.',
  publish: 'Final destination — YouTube + crossposts.',
};

function HealthBadge({ row }: { row: AssignmentRow }) {
  const adapter = row.active_provider?.adapter_ready ?? false;
  if (!adapter) {
    return (
      <span
        className="inline-flex items-center gap-1 text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded"
        style={{
          background: 'color-mix(in oklab, var(--accent-warning) 14%, transparent)',
          color: 'var(--accent-warning)',
        }}
        title="Adapter not yet implemented — resolver will fall back to mock"
      >
        <Wrench size={10} /> wip
      </span>
    );
  }
  if (!row.env_ok) {
    return (
      <span
        className="inline-flex items-center gap-1 text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded"
        style={{
          background: 'color-mix(in oklab, var(--accent-warning) 14%, transparent)',
          color: 'var(--accent-warning)',
        }}
        title={`Env var ${row.active_provider?.envKey} is not set — resolver will fall back to mock`}
      >
        <AlertTriangle size={10} /> no key
      </span>
    );
  }
  return (
    <span
      className="inline-flex items-center gap-1 text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded"
      style={{
        background: 'color-mix(in oklab, var(--accent-success) 14%, transparent)',
        color: 'var(--accent-success)',
      }}
      title="Real adapter ready and env key present"
    >
      <CheckCircle2 size={10} /> live
    </span>
  );
}

// ── Polina (concierge assistant) LLM row (Director 2026-07-05) ───────────────
// Separate endpoint from the media contracts (/api/providers/concierge). The
// choice is an app_config override applied live — the next Polina request uses it
// with no restart. env fallback when unset.
interface ConciergeOption {
  id: string;
  provider: string;
  model: string;
  display_name: string;
  envKey: string;
  env_ok: boolean;
}
interface ConciergeData {
  active_id: string;
  source: 'app_config' | 'env';
  options: ConciergeOption[];
}

// ── Суточный кран Полины по студии (Директор, 02.09) ─────────────────────────
// Ряд стоит РЯДОМ с выбором её модели: Директор приходит сюда управлять Полиной,
// и второе место для второй её ручки было бы лишней сущностью.
//
// Число — оценка НАГРУЗКИ по подписке, а не счёт: реальных долларов ходы Полины
// стоят $0,00. Подпись говорит это прямо, иначе цифра врёт о своей природе.
interface CapData {
  cap_usd: number;
  window_hours: number;
  source: 'app_config' | 'env';
  spent_usd: number;
  tripped: boolean;
}

function ConciergeCapRow() {
  const endpoint = '/api/system/concierge-cap';
  const { data, mutate, isLoading } = useSWR<{ data: CapData }>(endpoint, fetcher);
  const [draft, setDraft] = useState<string>('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cfg = data?.data;
  const value = draft !== '' ? draft : cfg ? String(cfg.cap_usd) : '';

  async function save(): Promise<void> {
    const capUsd = Number(value);
    if (!Number.isFinite(capUsd) || capUsd <= 0) {
      setError('Порог — положительное число');
      return;
    }
    setPending(true);
    setError(null);
    try {
      const res = await fetch(endpoint, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ cap_usd: capUsd }),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error((j as { error?: string }).error ?? 'Не сохранилось (' + res.status + ')');
      }
      setDraft('');
      await mutate();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setPending(false);
    }
  }

  const share = cfg && cfg.cap_usd > 0 ? Math.min(1, cfg.spent_usd / cfg.cap_usd) : 0;

  return (
    <div
      className="grid grid-cols-12 gap-3 items-center px-3 py-2 rounded-lg border border-glass"
      style={{ background: 'var(--bg-elevated)' }}
    >
      <div className="col-span-3 flex items-center gap-1.5">
        <div className="text-sm font-medium text-text-primary">Суточный кран</div>
        <PeekHint side="right" autoPeekMs={0}>
          Порог нагрузки Полины по всей студии за {cfg?.window_hours ?? 24} ч. Мы работаем по
          подписке: её ходы стоят $0,00 реальных денег, и это ОЦЕНКА нагрузки по прайсу API —
          мера того, сколько она наработала, а не счёт. При исчерпании ход отклоняется и
          приходит запрос на увеличение. Действует со следующего хода, без перезапуска.
        </PeekHint>
      </div>
      <div className="col-span-5 flex items-center gap-2">
        <span className="text-sm text-text-muted">$</span>
        <input
          type="number"
          min={1}
          step={10}
          value={value}
          disabled={isLoading || pending}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => {
            if (draft !== '' && Number(draft) !== cfg?.cap_usd) void save();
          }}
          className="w-28 h-9 px-2.5 rounded-lg bg-[var(--panel-glass-strong-bg)] border border-glass text-sm"
        />
        <span className="text-[11px] text-text-muted">за {cfg?.window_hours ?? 24} ч</span>
      </div>
      <div className="col-span-4 flex items-center justify-end gap-2">
        {cfg && (
          <span
            className="text-[11px] tabular-nums"
            style={{ color: cfg.tripped ? 'var(--accent-danger)' : 'var(--text-muted)' }}
          >
            наработано ${cfg.spent_usd.toFixed(2)} · {Math.round(share * 100)}%
            {cfg.tripped ? ' · ИСЧЕРПАН' : ''}
          </span>
        )}
        {cfg?.source === 'env' && (
          <span className="text-[10px] uppercase tracking-wider text-text-muted">умолчание</span>
        )}
        {error && (
          <span className="text-[11px]" style={{ color: 'var(--accent-danger)' }}>
            {error}
          </span>
        )}
      </div>
    </div>
  );
}

// Generic app_config model-picker row (one component, reused for Полина and the
// Visual Critic). Both endpoints return the same {active_id, source, options[]}
// shape and take a {provider, model} PUT — so one row serves both.
function ModelPickerRow({ endpoint, title, hint }: { endpoint: string; title: string; hint: string }) {
  const { data, mutate, isLoading } = useSWR<{ data: ConciergeData }>(endpoint, fetcher);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cfg = data?.data;
  const active = cfg?.options.find((o) => o.id === cfg.active_id);

  async function onChange(id: string): Promise<void> {
    const opt = cfg?.options.find((o) => o.id === id);
    if (!opt) return;
    setPending(true);
    setError(null);
    try {
      const res = await fetch(endpoint, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ provider: opt.provider, model: opt.model }),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error((j as { error?: string }).error ?? `Update failed (${res.status})`);
      }
      await mutate();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setPending(false);
    }
  }

  return (
    <div
      className="grid grid-cols-12 gap-3 items-center px-3 py-2 rounded-lg border border-glass"
      style={{ background: 'var(--bg-elevated)' }}
    >
      <div className="col-span-3 flex items-center gap-1.5">
        <div className="text-sm font-medium text-text-primary">{title}</div>
        <PeekHint side="right" autoPeekMs={0}>
          {hint}
        </PeekHint>
      </div>
      <div className="col-span-5">
        <select
          value={cfg?.active_id ?? ''}
          disabled={isLoading || pending}
          onChange={(e) => onChange(e.target.value)}
          className="w-full h-9 px-2.5 rounded-lg bg-[var(--panel-glass-strong-bg)] border border-glass text-sm"
        >
          {(cfg?.options ?? []).map((o) => (
            <option key={o.id} value={o.id}>
              {o.display_name}
              {!o.env_ok ? ' (no key)' : ''}
            </option>
          ))}
        </select>
      </div>
      <div className="col-span-2 flex items-center gap-2">
        {active &&
          (active.env_ok ? (
            <span
              className="inline-flex items-center gap-1 text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded"
              style={{
                background: 'color-mix(in oklab, var(--accent-success) 14%, transparent)',
                color: 'var(--accent-success)',
              }}
            >
              <CheckCircle2 size={10} /> live
            </span>
          ) : (
            <span
              className="inline-flex items-center gap-1 text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded"
              style={{
                background: 'color-mix(in oklab, var(--accent-warning) 14%, transparent)',
                color: 'var(--accent-warning)',
              }}
              title={`Env var ${active.envKey} is not set`}
            >
              <AlertTriangle size={10} /> no key
            </span>
          ))}
        {cfg?.source === 'env' && (
          <span className="text-[10px] uppercase tracking-wider text-text-muted" title="Using .env default (no override saved)">
            env
          </span>
        )}
      </div>
      <div className="col-span-2 flex justify-end">
        {pending && <span className="text-xs text-text-muted">Saving…</span>}
      </div>
      {error && (
        <div className="col-span-12 text-xs" style={{ color: 'var(--accent-danger)' }}>
          {error}
        </div>
      )}
    </div>
  );
}

export function ProviderSettings() {
  // Phase 4d: the topbar workspace scope doubles as the provider-editing scope.
  // Studio scope edits the global tier; a series scope edits that series'
  // overlay (storage/publish stay global — series_overridable=false).
  const { seriesId } = useWorkspaceScope();
  const { data, mutate, isLoading } = useSWR<{ data: AssignmentRow[] }>(
    seriesId ? `/api/providers/assignments?series_id=${seriesId}` : '/api/providers/assignments',
    fetcher,
  );
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function update(
    contract: string,
    patch: { active_provider_id?: string | null; is_active?: boolean },
  ): Promise<void> {
    setPending(contract);
    setError(null);
    try {
      const current = data?.data.find((r) => r.contract === contract);
      const body = {
        active_provider_id:
          patch.active_provider_id !== undefined
            ? patch.active_provider_id
            : current?.active_provider_id,
        // In series scope is_active is a global switch — never sent.
        is_active: seriesId ? undefined : patch.is_active ?? current?.is_active,
        series_id: seriesId ?? undefined,
      };
      const res = await fetch(`/api/providers/assignments/${contract}`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error((j as { error?: string }).error ?? `Update failed (${res.status})`);
      }
      await mutate();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setPending(null);
    }
  }

  return (
    <Card>
      <CardBody>
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-text-muted">
              Providers
            </h2>
            <PeekHint autoPeekMs={3500}>
              {seriesId
                ? 'Series scope (topbar switcher): edits THIS series’ provider overrides. «override» = this series diverges from the studio default; Reset returns it. Storage/publish stay studio-level.'
                : 'Global tier — applies to every episode unless a series override or per-stage override says otherwise. Resolver cache invalidates on save.'}
            </PeekHint>
          </div>
          {seriesId && (
            <span
              className="text-[10px] uppercase tracking-wider px-2 py-0.5 rounded"
              style={{
                background: 'color-mix(in oklab, var(--accent-info) 14%, transparent)',
                color: 'var(--accent-info)',
              }}
              title="Editing the workspace-scoped series' provider overrides"
            >
              series scope
            </span>
          )}
        </div>

        {isLoading && <p className="text-sm text-text-secondary">Loading…</p>}

        {error && (
          <p
            className="text-xs mb-3 px-3 py-2 rounded-lg"
            style={{
              background: 'color-mix(in oklab, var(--accent-danger) 10%, transparent)',
              color: 'var(--accent-danger)',
            }}
          >
            {error}
          </p>
        )}

        {data?.data && (
          <div className="space-y-2">
            {data.data.map((row) => {
              const isUpdating = pending === row.contract;
              const scopedLocked = Boolean(seriesId) && !row.series_overridable;
              const dim = !row.is_active || scopedLocked ? 'opacity-50' : '';
              return (
                <div
                  key={row.contract}
                  className={`grid grid-cols-12 gap-3 items-center px-3 py-2 rounded-lg border border-glass ${dim}`}
                  style={{ background: 'var(--bg-elevated)' }}
                >
                  <div className="col-span-3 flex items-center gap-1.5">
                    <div className="text-sm font-medium text-text-primary">
                      {CONTRACT_LABEL[row.contract] ?? row.contract}
                    </div>
                    {CONTRACT_NOTE[row.contract] && (
                      <PeekHint side="right" autoPeekMs={0}>
                        {CONTRACT_NOTE[row.contract]}
                      </PeekHint>
                    )}
                  </div>

                  <div className="col-span-5">
                    <select
                      value={row.active_provider_id}
                      disabled={isUpdating || !row.is_active || scopedLocked}
                      title={scopedLocked ? 'Studio/channel-level contract — no per-series override' : undefined}
                      onChange={(e) =>
                        update(row.contract, { active_provider_id: e.target.value })
                      }
                      className="w-full h-9 px-2.5 rounded-lg bg-[var(--panel-glass-strong-bg)] border border-glass text-sm"
                    >
                      {row.candidates.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.display_name}
                          {c.cost_hint ? ` — ${c.cost_hint}` : ''}
                          {!c.adapter_ready && c.id !== 'mock' ? ' (wip)' : ''}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="col-span-2 flex items-center gap-2">
                    <HealthBadge row={row} />
                    {seriesId && row.series_overridable && (
                      <span
                        className="text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded"
                        style={{
                          background: row.override_provider_id
                            ? 'color-mix(in oklab, var(--accent-warning) 14%, transparent)'
                            : 'color-mix(in oklab, var(--text-muted) 14%, transparent)',
                          color: row.override_provider_id ? 'var(--accent-warning)' : 'var(--text-muted)',
                        }}
                        title={
                          row.override_provider_id
                            ? `This series diverges from the studio default (${row.inherited_provider_id})`
                            : 'Inherits the studio default'
                        }
                      >
                        {row.override_provider_id ? 'override' : 'inherited'}
                      </span>
                    )}
                    {row.effective_provider_id !== row.active_provider_id && (
                      <span
                        className="text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded"
                        style={{
                          background: 'color-mix(in oklab, var(--accent-info) 12%, transparent)',
                          color: 'var(--accent-info)',
                        }}
                        title={`Resolver currently delivers '${row.effective_provider_id}'`}
                      >
                        →{row.effective_provider_id}
                      </span>
                    )}
                  </div>

                  <div className="col-span-2 flex justify-end">
                    {seriesId ? (
                      row.override_provider_id && (
                        <button
                          onClick={() => update(row.contract, { active_provider_id: null })}
                          disabled={isUpdating}
                          className="text-xs text-text-secondary hover:text-text-primary transition-colors disabled:opacity-40"
                          title={`Remove the override — back to the studio default (${row.inherited_provider_id})`}
                        >
                          Reset
                        </button>
                      )
                    ) : (
                      <button
                        onClick={() =>
                          update(row.contract, { is_active: !row.is_active })
                        }
                        disabled={isUpdating}
                        className="inline-flex items-center gap-1.5 text-xs text-text-secondary hover:text-text-primary transition-colors disabled:opacity-40"
                        title={row.is_active ? 'Deactivate contract' : 'Activate contract'}
                      >
                        {row.is_active ? (
                          <>
                            <ToggleRight size={18} style={{ color: 'var(--accent-success)' }} />
                            on
                          </>
                        ) : (
                          <>
                            <ToggleLeft size={18} />
                            off
                          </>
                        )}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <div className="mt-3 pt-3 border-t border-glass space-y-2">
          <div className="text-[11px] uppercase tracking-wider text-text-muted">Assistant</div>
          <ModelPickerRow
            endpoint="/api/providers/concierge"
            title="Полина (ассистент)"
            hint="Prod Assistant LLM. Switch takes effect on the fly (next request) — no restart. Env is the fallback default."
          />
          <ConciergeCapRow />
        </div>

        <div className="mt-3 pt-3 border-t border-glass space-y-2">
          <div className="text-[11px] uppercase tracking-wider text-text-muted">Critics</div>
          <ModelPickerRow
            endpoint="/api/providers/visual-critic"
            title="Visual Critic (глаза)"
            hint="Vision model that inspects rendered refs/shots against the storyboard. Vision-capable models only. Takes effect on the next critic run — no restart. Env is the fallback default."
          />
        </div>

        <div className="mt-4 flex items-center gap-2 text-[11px] text-text-muted">
          <span>Health legend</span>
          <PeekHint autoPeekMs={0} side="top">
            <strong>Live</strong> = adapter wired + env key set; real provider call.{' '}
            <strong>No key</strong> = adapter ready, but env var missing — resolver auto-falls back
            to mock so the pipeline keeps moving.{' '}
            <strong>Wip</strong> = adapter not yet implemented (the dropdown lists future options).{' '}
            Per-stage overrides will appear in the pipeline kebab when Phase 8 step 9 ships.
          </PeekHint>
        </div>
      </CardBody>
    </Card>
  );
}
