// Оживить кадр говорящим человеком: кадр + дорожка речи → живой клип с губами.
//
// ПОЧЕМУ ПЕРОМ (02.09). Станция оживления встала на живом лице: Seedance
// отвечает `content_policy_violation · partner_validation_failed` — «likenesses
// of real people». Десять вызовов подряд, два разных кадра, оба тира, ноль
// успехов. Замена провайдера обоснована и разрешена (Директор, 30.08: «по
// провайдерам возможна обоснованная замена, а по деньгам — жёстко»): Kling —
// другой вендор, и валидатор ByteDance к нему отношения не имеет.
//
// ЧЕМ ОН ОТЛИЧАЕТСЯ ОТ `gen-video`:
//  · вход — кадр И ЗВУК, а не кадр и промпт; губы модель сводит сама, отдельный
//    липсинк (`dub-clip --lipsync`) поверх не нужен и только испортит;
//  · ДЛИТЕЛЬНОСТИ У НЕГО НЕТ. Клип выходит ровно в дорожку (замер: речь 2,26 с →
//    клип 2,40 с). Значит зазор — вдох до и оседание после — планируется
//    МОНТАЖОМ, а не заказывается аргументом. Просить длительность нечем и незачем;
//  · камеру он не двигает вовсе. Для обращения в камеру это ровно то, что нужно;
//    для человека, который идёт и говорит, нужна связка seedance + липсинк (§9.34).
//
// Contract: `--help`.
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { sb } from './_env';
import { defineTool } from './_tool';
import { shotFromFilename, traceInStudio, assertEpisodeReadyToSpend } from './_asset';
import { falKey, falUpload, falRunJob } from '../../lib/providers/fal-queue';
import { probeDurationSeconds } from '../../lib/providers/ffmpeg-stitch';
import { recordCost } from '../../lib/budget';

const MODEL = 'fal-ai/kling-video/ai-avatar/v2/standard';
/** Цена секунды готового клипа, замер 02.09. */
const COST_PER_SECOND = 0.056;
/** Промпт здесь — НЕ постановка, а поведение: камера и крупность заданы кадром. */
const DEFAULT_PROMPT = 'He speaks to the camera, calm and unhurried, standing still.';

export default defineTool(
  {
    name: 'gen-avatar',
    summary:
      'Кадр + дорожка речи → живой говорящий клип. Губы сводит сам; длительность равна дорожке.',
    args: {
      frame: { about: 'кадр-опора (PNG); путь от корня `webapp/` или абсолютный' },
      voice: { about: 'дорожка речи (mp3) — она же задаёт длину клипа' },
      out: { about: 'куда положить mp4; директории создаются' },
      prompt: {
        about: 'поведение человека одной фразой. Постановку задаёт КАДР, не эта строка',
        default: DEFAULT_PROMPT,
      },
      shot: {
        about: 'номер кадра, `sh01` — по нему изделие заводится в студию. Пусто — выводится из имени файла',
        default: '',
      },
      status: {
        about: 'статус строки изделия в студии',
        default: 'REVIEW',
        values: ['DRAFT', 'REVIEW', 'APPROVED'],
      },
    },
    env: {
      RUN_EPISODE_ID: { about: 'эпизод, на который списывается трата; без него инструмент не стартует' },
      RUN_SERIES_ID: { about: 'сериал, над которым идёт работа; умолчания нет — чужой сериал молча делает не ту работу' },
    },
    reads: ['assets', 'episodes'],
    writes: ['budget_log', 'assets'],
    stations: ['shot_video'],
  },
  async ({ arg, env }) => {
    // Гейт денег ПЕРВЫМ действием — отказ должен стоить ноль.
    await assertEpisodeReadyToSpend(env('RUN_EPISODE_ID'));

    const frame = resolve(process.cwd(), arg('frame'));
    const voice = resolve(process.cwd(), arg('voice'));
    if (!existsSync(frame)) throw new Error(`кадр не найден: ${frame}`);
    if (!existsSync(voice)) throw new Error(`дорожка не найдена: ${voice}`);

    const out = resolve(process.cwd(), arg('out'));
    mkdirSync(dirname(out), { recursive: true });

    const voiceSec = await probeDurationSeconds(voice);
    console.log(
      `провайдер=kling-avatar (${MODEL}) · речь ${voiceSec?.toFixed(2) ?? '?'} с · ` +
        'длительность клипа = длительность дорожки',
    );

    const key = falKey();
    const t0 = Date.now();
    const image_url = await falUpload(frame, 'frame.png', 'image/png', key);
    const audio_url = await falUpload(voice, 'voice.mp3', 'audio/mpeg', key);
    await falRunJob(MODEL, { image_url, audio_url, prompt: arg('prompt') }, key, /\.mp4/, out);
    const ms = Date.now() - t0;

    // Цена считается по ФАКТИЧЕСКОЙ длине готового клипа, а не по заказанной:
    // заказать её нечем, и оценка по дорожке разойдётся с счётом провайдера.
    const clipSec = (await probeDurationSeconds(out)) ?? voiceSec ?? 0;
    const cost = Number((clipSec * COST_PER_SECOND).toFixed(4));

    try {
      await recordCost(sb as never, {
        jobId: null,
        episodeId: env('RUN_EPISODE_ID'),
        agentId: 'DIRECT-RUN',
        apiProvider: 'fal_ai',
        modelOrTier: MODEL,
        operation: `avatar:${out.split(/[\/]/).pop()}`,
        costUsd: cost,
        durationMs: ms,
        // Деньги уже у провайдера — отказ по потолку здесь только потерял бы улику.
        enforceCeiling: false,
      });
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      console.error(`LEDGER FAILED (money spent, not recorded): ${message}`);
      process.exit(2);
    }

    console.log(`OK ${out}`);
    console.log(
      `cost $${cost.toFixed(3)} · ${(ms / 1000).toFixed(0)}s · клип ${clipSec.toFixed(2)}с · ledger ok`,
    );

    const shot = arg('shot') || shotFromFilename(arg('out')) || shotFromFilename(arg('frame'));
    if (shot) {
      await traceInStudio({
        episodeId: env('RUN_EPISODE_ID'),
        kind: 'clip',
        file: arg('out'),
        shot,
        status: arg('status'),
        description: `клип ${shot} · ${clipSec.toFixed(2)}с · аватар ${MODEL} · $${cost.toFixed(3)}`,
        origin: 'gen-avatar',
        recipe: {
          prompt: arg('prompt'),
          provider: 'kling-avatar',
          model: MODEL,
          cost_usd: cost,
        },
      });
    } else {
      console.error('СЛЕД НЕ ОСТАВЛЕН: номер кадра не задан и не выводится из имени');
    }
  },
);
