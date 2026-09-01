// Сторож закона «в леджер — ОДНОЙ дверью `recordCost`».
//
// ПОЧЕМУ ОН ЕСТЬ. `episodes.budget_spent` — число, по которому вся студия меряет
// потолок эпизода: его читают `assertBudgetAvailable`, шапка эпизода, страница
// бюджета. Бампает его ровно одна функция — `recordCost`. Три пера прямого
// прогона (`gen-frame`, `gen-video`, `hear`) писали строку в `budget_log` СЫРЫМ
// insert'ом, минуя её: строка появлялась, счётчик стоял. Замер 30.08 по E03 —
// счётчик $3,91 при $43,32 производственных трат, девять процентов правды.
// Сторож потолка пропустил бы производство вдесятеро за потолок.
//
// Класс, а не поле: правку 11.08 и правку 29.08 положили рядом с этим же местом
// и оба раза починили ОДНО поле. Пока писать в леджер можно двумя способами,
// каждое новое перо решает вопрос заново — и решает молчанием.
//
// Тест читает ИСХОДНИКИ, а не поведение: перья прямого прогона — процессы вне
// Next, их нельзя импортировать, а вопрос здесь текстуальный по существу —
// «есть ли вторая дверь».
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { execFileSync } from 'node:child_process';

/**
 * Кому сырая вставка РАЗРЕШЕНА — с причиной. Оба пишут траты Полины, которые по
 * решению Директора (10.08) не упираются в производственный потолок эпизода;
 * `recordCost` для них — отдельный разговор, заведённый в THEO-INBOX.
 * Список закрытый: чтобы добавить сюда файл, нужно назвать причину здесь же.
 */
const ALLOWED = new Set([
  'lib/budget.ts', // сама дверь
  'lib/concierge/cost.ts', // деньги Полины по OpenAI API
  'scripts/mind-bridge.ts', // подписочная оценка ходов ума
]);

function trackedFiles(): string[] {
  return execFileSync('git', ['ls-files', '*.ts', '*.tsx'], {
    cwd: process.cwd(),
    encoding: 'utf-8',
    maxBuffer: 32 * 1024 * 1024,
  })
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
}

describe('леджер имеет одну дверь', () => {
  it('никто, кроме названных, не вставляет строку в budget_log напрямую', () => {
    const offenders: string[] = [];
    for (const rel of trackedFiles()) {
      if (ALLOWED.has(rel)) continue;
      if (rel.startsWith('__tests__/')) continue;
      let src: string;
      try {
        src = readFileSync(resolve(process.cwd(), rel), 'utf-8');
      } catch {
        continue; // файл удалён в рабочей копии — не наше дело
      }
      if (!src.includes('budget_log')) continue;
      // Ищем вставку, а не чтение: `.from('budget_log')` … `.insert(`.
      if (/from\(\s*['"`]budget_log['"`]\s*\)\s*(?:\r?\n\s*)?\.insert\(/.test(src)) {
        offenders.push(rel);
      }
    }
    expect(
      offenders,
      `сырая вставка в budget_log минует recordCost — счётчик budget_spent останется ` +
        `врать, а потолок эпизода перестанет ограничивать: ${offenders.join(', ')}`,
    ).toEqual([]);
  });

  it('перья прямого прогона зовут recordCost', () => {
    for (const pen of ['gen-frame', 'gen-video', 'hear', 'gen-speech', 'dub-clip', 'voice-clone']) {
      const src = readFileSync(resolve(process.cwd(), 'scripts', 'run', `${pen}.ts`), 'utf-8');
      expect(src, `${pen} не зовёт recordCost`).toContain('recordCost(');
    }
  });
});
