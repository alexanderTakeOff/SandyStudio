// ОПЫТ 03.09: даёт ли Kling img2vid ОРБИТ на кадре с реальным человеком.
//
// Директор: «в то, что клинг не умеет двигать камеру — верится с трудом. Перепроверь.
// Но даже лёгкий орбит — рабочий вариант. Сделай отдельный тест.»
//
// Что проверяется и почему это не противоречит прежнему выводу:
// O7/O14 мерили `kling-video/ai-avatar/v2/standard` — СПЕЦИАЛЬНУЮ модель говорящей
// головы, которая сводит губы под дорожку. Она камеру не двигает, и это её предел.
// Здесь берётся ОБЫЧНЫЙ img2vid того же вендора: у него камера управляется промптом,
// а v3 заявляет орбит до 180°. Вопрос опыта: (1) пустит ли он реальное лицо,
// (2) выполнит ли обход по дуге.
//
// Разовый скрипт, а не перо: инструмент заводится под доказанную способность.
import { resolve } from 'node:path';
import { sb } from '../../../scripts/run/_env';
import { falKey, falUpload, falRunJob } from '../../../lib/providers/fal-queue';
import { probeDurationSeconds } from '../../../lib/providers/ffmpeg-stitch';
import { recordCost } from '../../../lib/budget';

const MODEL = 'fal-ai/kling-video/v3/standard/image-to-video';
const COST_PER_SECOND = 0.084; // audio off — fal, 03.09
const DURATION = 5;

// Заказан ДЕЙСТВИЕМ и геометрией, без наречий меры (закон 9 · К11):
// «медленно» и «слегка» модель не исполняет, дугу и её долю — исполняет.
const PROMPT = [
  'The camera travels along an arc to the right around the man,',
  'covering about a quarter of a circle around him,',
  'keeping him centred in the frame and staying at the height of his eyes.',
  'He stands still and looks into the lens.',
  'Behind him the granite dam, the arch and the city skyline shift across the frame',
  'as the camera travels.',
].join(' ');

async function main(): Promise<void> {
  const frame = resolve(process.cwd(), 'tmp/s22e03/v2/sh12.png');
  const out = resolve(process.cwd(), 'tmp/s22e03/v2/orbit_test.mp4');
  const episodeId = process.env.RUN_EPISODE_ID;
  if (!episodeId) throw new Error('RUN_EPISODE_ID не задан');

  console.log(`опыт: орбит · ${MODEL} · ${DURATION} с · ~$${(DURATION * COST_PER_SECOND).toFixed(2)}`);
  const key = falKey();
  const t0 = Date.now();
  const start_image_url = await falUpload(frame, 'frame.png', 'image/png', key);
  await falRunJob(
    MODEL,
    { start_image_url, prompt: PROMPT, duration: DURATION, generate_audio: false },
    key,
    /\.mp4/,
    out,
  );
  const ms = Date.now() - t0;

  const clipSec = (await probeDurationSeconds(out)) ?? DURATION;
  const cost = Number((clipSec * COST_PER_SECOND).toFixed(4));
  await recordCost(sb as never, {
    jobId: null,
    episodeId,
    agentId: 'DIRECT-RUN',
    apiProvider: 'fal_ai',
    modelOrTier: MODEL,
    operation: 'clip:orbit_test',
    costUsd: cost,
    durationMs: ms,
    enforceCeiling: false,
  });
  console.log(`OK ${out} · ${clipSec.toFixed(2)} с · $${cost.toFixed(3)} · ${(ms / 1000).toFixed(0)}s · ledger ok`);
}

main().catch((e) => {
  console.error(`ОТКАЗ: ${e instanceof Error ? e.message : String(e)}`);
  process.exit(1);
});
