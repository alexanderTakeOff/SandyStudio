// ──────────────────────────────────────────────────────────────────────────────
// app/api/system/concierge-cap/route.ts
// Суточный кран Полины по студии — Director-only GET/PUT (Директор, 02.09).
//
// GET  → текущий порог, израсходованное за окно, источник числа (app_config|env).
// PUT  → {cap_usd, window_hours?} в app_config; действует со следующего хода моста.
//
// ЧТО ИМЕННО СЧИТАЕТСЯ. Полина работает по подписке: её ходы стоят $0,00 реальных
// денег и приходят в леджер оценкой нагрузки по прайсу API. Кран считает ЭТУ
// оценку — считать «настоящие деньги» значит не считать ничего. Панель обязана
// называть это нагрузкой, а не счётом, иначе цифра врёт о своей природе.
//
// Зеркало app/api/providers/concierge/route.ts (правка app_config Директором).
// ──────────────────────────────────────────────────────────────────────────────

import { z } from 'zod';
import { requireDirector } from '@/lib/api/auth';
import { withApiHandler } from '@/lib/api/handler';
import { apiOk } from '@/lib/api/response';
import { parseJson } from '@/lib/api/zod-helpers';
import { logEvent } from '@/lib/api/events';
import {
  getStudioConciergeCap,
  setStudioConciergeCap,
  isConciergeBudgetTripped,
  conciergeBudgetCapConfig,
} from '@/lib/concierge/cost';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = withApiHandler(async () => {
  const { supabase } = await requireDirector();
  const cap = await getStudioConciergeCap(supabase);
  const status = await isConciergeBudgetTripped(supabase, {
    capUsd: cap.capUsd,
    windowHours: cap.windowHours,
    maxCalls: conciergeBudgetCapConfig().maxCalls,
  });
  return apiOk({
    cap_usd: cap.capUsd,
    window_hours: cap.windowHours,
    source: cap.source,
    spent_usd: Number(status.spent.toFixed(2)),
    tripped: status.tripped,
    // Природа числа — часть ответа, а не подпись в вёрстке: любой потребитель
    // API должен знать, что это оценка нагрузки по подписке, а не счёт.
    unit: 'subscription_estimate_usd',
  });
});

const Body = z
  .object({
    cap_usd: z.number().positive().max(100_000),
    window_hours: z.number().positive().max(168).optional(),
  })
  .strict();

export const PUT = withApiHandler(async (req) => {
  const { supabase, user } = await requireDirector();
  const body = await parseJson(req, Body);
  const windowHours = body.window_hours ?? (await getStudioConciergeCap(supabase)).windowHours;
  await setStudioConciergeCap(supabase, body.cap_usd, windowHours);
  await logEvent(supabase, {
    event_type: 'config_updated',
    severity: 'info',
    title: `Суточный кран Полины → $${body.cap_usd} / ${windowHours} ч`,
    description:
      `Директор задал порог суточной нагрузки Полины по студии: $${body.cap_usd} за ${windowHours} ч ` +
      `(оценка по подписке, не счёт). При исчерпании ход отклоняется и приходит запрос на увеличение.`,
    actor: user.email ?? user.id,
    metadata: { kind: 'concierge_daily_cap_changed', cap_usd: body.cap_usd, window_hours: windowHours },
  });
  return apiOk({ cap_usd: body.cap_usd, window_hours: windowHours });
});
