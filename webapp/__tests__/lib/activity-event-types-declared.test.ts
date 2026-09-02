// Сторож закона «имя события существует, а не изобретено на месте».
//
// ПОЧЕМУ ОН ЕСТЬ. `activity_events.event_type` охраняется CHECK-констрейнтом.
// Имя, которого в нём нет, база отвергает — а `logEvent` до 30.08 ошибку глотал.
// Цена, замеренная аудитом: НОЛЬ записей о правке настроек СЛОВОМ против 186 о
// правке мышкой. Всё, что Директор задавал через перо `set-episode` — потолок,
// утверждение бюджета, провайдер, аспект, разрешение, тир, — не оставило следа
// вообще, и отличить его решение от самоназначенного было нечем.
//
// Класс пережил уже ДВЕ починки (миграции 0035 и 0059), потому что каждая
// добавляла недостающее ИМЯ, а не закрывала возможность изобрести следующее.
// Здесь закрывается возможность: список разрешённых имён вычитывается из самой
// свежей миграции, объявляющей констрейнт, и сверяется с литералами в коде.
//
// Сторож НЕ утверждает, что миграция применена к базе, — это другой вопрос. Он
// утверждает, что код не пишет имени, которого не объявляла ни одна миграция.
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { execFileSync } from 'node:child_process';

const MIGRATIONS = resolve(process.cwd(), 'supabase', 'migrations');
const CONSTRAINT = 'activity_events_type_valid';

/** Имена, объявленные самой свежей миграцией, которая переписывает констрейнт. */
function declaredEventTypes(): Set<string> {
  const files = readdirSync(MIGRATIONS)
    .filter((f) => f.endsWith('.sql'))
    .sort();
  let latest: string | null = null;
  for (const f of files) {
    const src = readFileSync(resolve(MIGRATIONS, f), 'utf-8');
    if (src.includes(`ADD CONSTRAINT ${CONSTRAINT}`)) latest = src;
  }
  if (!latest) throw new Error(`ни одна миграция не объявляет ${CONSTRAINT}`);
  const body = latest.slice(latest.indexOf(`ADD CONSTRAINT ${CONSTRAINT}`));
  const names = new Set<string>();
  for (const m of body.matchAll(/'([a-z0-9_]+)'/g)) names.add(m[1]);
  return names;
}

/**
 * Имена, которые код ВСТАВЛЯЕТ в activity_events. Ищем литерал у ключа
 * `event_type`; чтения (`eq('event_type', ...)`) под этот образец не попадают.
 */
function emittedEventTypes(): Map<string, string[]> {
  const files = execFileSync('git', ['ls-files', '*.ts', '*.tsx'], {
    cwd: process.cwd(),
    encoding: 'utf-8',
    maxBuffer: 32 * 1024 * 1024,
  })
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .filter((f) => !f.startsWith('__tests__/') && !f.includes('types.gen'));

  const found = new Map<string, string[]>();
  for (const rel of files) {
    let src: string;
    try {
      src = readFileSync(resolve(process.cwd(), rel), 'utf-8');
    } catch {
      continue;
    }
    if (!src.includes('event_type')) continue;
    for (const m of src.matchAll(/event_type:\s*'([a-z0-9_]+)'/g)) {
      const name = m[1];
      found.set(name, [...(found.get(name) ?? []), rel]);
    }
  }
  return found;
}

describe('типы событий ленты объявлены, а не изобретены', () => {
  it('каждое имя, которое пишет код, объявлено миграцией', () => {
    const declared = declaredEventTypes();
    // `message` и `tool_call` живут в concierge_turns, а не в ленте, — они
    // намеренно вне констрейнта (см. шапку миграции 0059).
    const ELSEWHERE = new Set(['message', 'tool_call']);
    const offenders: string[] = [];
    for (const [name, files] of emittedEventTypes()) {
      if (declared.has(name) || ELSEWHERE.has(name)) continue;
      offenders.push(`${name} (${files.join(', ')})`);
    }
    expect(
      offenders,
      'имя события не объявлено ни одной миграцией — база отвергнет вставку, ' +
        `и след решения потеряется: ${offenders.join('; ')}`,
    ).toEqual([]);
  });

  it('перо set-episode пишет тем же типом, что и панель настроек', () => {
    const pen = readFileSync(resolve(process.cwd(), 'scripts', 'run', 'set-episode.ts'), 'utf-8');
    const panel = readFileSync(
      resolve(process.cwd(), 'app', 'api', 'episodes', '[id]', 'settings', 'route.ts'),
      'utf-8',
    );
    // Один факт — одно имя; рука различается метаданными, а не родом события.
    expect(pen).toContain("event_type: 'episode_settings_changed'");
    expect(panel).toContain("event_type: 'episode_settings_changed'");
    expect(pen).toContain("hand: 'word'");
    expect(panel).toContain("hand: 'mouse'");
  });
});
