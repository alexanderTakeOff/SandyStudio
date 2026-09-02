// ──────────────────────────────────────────────────────────────────────────────
// lib/providers/fal-queue.ts
// Очередь fal: загрузка входа в сторадж, сабмит задания, поллинг, выемка медиа.
//
// ПОЧЕМУ ОБЩИЙ МОДУЛЬ. Эти три функции были написаны один раз внутри
// `scripts/run/dub-clip.ts` и там же заперты. Второй потребитель (`gen-avatar`,
// 02.09) сделал бы их ВТОРОЙ копией — а копия расходится с оригиналом на первой
// же правке: у обеих внутри и адрес стораджа, и форма тела запроса, и шаг
// поллинга. Вынесено ДО появления второй копии, а не после.
//
// Каждая строка здесь оплачена прогоном:
//  · тело запроса к стораджу — JSON; в query тот же запрос отвечает 422,
//    а `rest.fal.run` не резолвится вовсе;
//  · `request_id` пишется на диск ДО первого опроса: харнесс убивает фоновые
//    задания, а задание провайдера продолжает считаться — по сохранённому id
//    результат забирается позже, иначе он оплачен и потерян;
//  · результат ищется РЕКУРСИВНО по дереву ответа: разные модели кладут ссылку
//    на разную глубину, и фиксированный путь ломается на каждой новой.
// ──────────────────────────────────────────────────────────────────────────────

import { readFileSync, writeFileSync } from 'node:fs';

const STORAGE_INITIATE = 'https://rest.alpha.fal.ai/storage/upload/initiate';
const QUEUE_BASE = 'https://queue.fal.run';
const POLL_STEP_MS = 10_000;
const POLL_MAX_STEPS = 90;

/** Ключ провайдера. Секрет наружу не печатается — только факт отсутствия. */
export function falKey(): string {
  const key = (process.env.FAL_KEY ?? process.env.FAL_API_KEY)?.trim();
  if (!key) throw new Error('FAL_KEY не задан');
  return key;
}

/** Кладёт файл в сторадж fal и возвращает его URL. Большой вход через data-URI не идёт. */
export async function falUpload(
  path: string,
  name: string,
  contentType: string,
  key: string,
): Promise<string> {
  const init = await fetch(STORAGE_INITIATE, {
    method: 'POST',
    headers: { 'content-type': 'application/json', Authorization: `Key ${key}` },
    body: JSON.stringify({ file_name: name, content_type: contentType }),
  });
  const text = await init.text();
  if (!init.ok) throw new Error(`сторадж ${init.status}: ${text.slice(0, 200)}`);
  const { upload_url, file_url } = JSON.parse(text) as { upload_url: string; file_url: string };
  const put = await fetch(upload_url, {
    method: 'PUT',
    headers: { 'content-type': contentType },
    body: readFileSync(path),
  });
  if (!put.ok) throw new Error(`загрузка ${put.status}`);
  return file_url;
}

/** Ищет ссылку на медиа по всему дереву ответа — глубина у разных моделей разная. */
export function findMediaUrl(node: unknown, pattern: RegExp): string | null {
  if (!node || typeof node !== 'object') return null;
  for (const value of Object.values(node as Record<string, unknown>)) {
    if (typeof value === 'string' && value.startsWith('https://') && pattern.test(value)) return value;
    const nested = findMediaUrl(value, pattern);
    if (nested) return nested;
  }
  return null;
}

/**
 * Сабмит + поллинг + выемка результата в файл `out`.
 * Рядом с `out` остаётся `<out>.request.json` — по нему результат забирается
 * повторно, если процесс убили на середине.
 */
export async function falRunJob(
  model: string,
  payload: unknown,
  key: string,
  pattern: RegExp,
  out: string,
): Promise<void> {
  const submit = await fetch(`${QUEUE_BASE}/${model}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', Authorization: `Key ${key}` },
    body: JSON.stringify(payload),
  });
  const body = await submit.text();
  if (!submit.ok) throw new Error(`${model} ${submit.status}: ${body.slice(0, 300)}`);
  const job = JSON.parse(body) as { request_id: string; status_url: string; response_url: string };
  writeFileSync(`${out}.request.json`, JSON.stringify(job, null, 2));
  for (let i = 0; i < POLL_MAX_STEPS; i += 1) {
    await new Promise((r) => setTimeout(r, POLL_STEP_MS));
    const st = (await (
      await fetch(job.status_url, { headers: { Authorization: `Key ${key}` } })
    ).json()) as { status?: string };
    if (st.status === 'COMPLETED') break;
    if (st.status === 'FAILED') throw new Error(`${model}: задание упало`);
  }
  const result = await (
    await fetch(job.response_url, { headers: { Authorization: `Key ${key}` } })
  ).text();
  const url = findMediaUrl(JSON.parse(result), pattern);
  if (!url) throw new Error(`${model} не отдал результат: ${result.slice(0, 200)}`);
  writeFileSync(out, new Uint8Array(await (await fetch(url)).arrayBuffer()));
}
