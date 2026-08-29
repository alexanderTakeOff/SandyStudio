// Озвучить готовый клип: губы под дорожку, атмосфера места, сведение до
// вещательного уровня.
//
// ПОЧЕМУ ПЕРОМ (26.08). Клип Полины вышел НЕМЫМ: видео-провайдер речи не даёт, а
// положить её сверху было нечем — рецепт в маршруте был, инструмента не было.
// Директор: «последние несколько раз подряд у нас проблемы со звуком в финале».
//
// ТРИ СЛОЯ, И КАЖДЫЙ ОПЛАЧЕН БРАКОМ:
//  · липсинк не трогает движение базового клипа (0,99 → 0,98), но ОБРЕЗАЕТ его
//    по длине звука — дорожка готовится под клип, а не под текст;
//  · атмосфера ставится ПО ВИДЕО, и вход для неё — техзадание: увидит говорящий
//    рот — сочинит речь на несуществующем языке, поэтому подаётся полоса кадра
//    БЕЗ лица;
//  · `amix` просаживает уровень даже с `normalize=0`, а дорожка из TTS приходит
//    моно 32 кГц — часть плееров её не играет вовсе. Отсюда `loudnorm`, 48 кГц и
//    стерео в конце цепочки.
//
// Contract: `--help`.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { sb, runEnv } from './_env';
import { defineTool } from './_tool';
import { runFfmpeg, probeDurationSeconds, runFfprobe } from '../../lib/providers/ffmpeg-stitch';
import { recordCost } from '../../lib/budget';

const LIPSYNC_MODEL = 'fal-ai/sync-lipsync/v3';
const AMBIENCE_MODEL = 'fal-ai/thinksound';
const LIPSYNC_COST = 0.15;
const AMBIENCE_COST = 0.05;
/** Голос громче фона во столько раз по умолчанию: фон — «не тишина», а не событие. */
const DEFAULT_AMBIENCE_LEVEL = 0.05;

async function upload(path: string, name: string, contentType: string, key: string): Promise<string> {
  const init = await fetch('https://rest.alpha.fal.ai/storage/upload/initiate', {
    method: 'POST',
    headers: { 'content-type': 'application/json', Authorization: `Key ${key}` },
    body: JSON.stringify({ file_name: name, content_type: contentType }),
  });
  const text = await init.text();
  if (!init.ok) throw new Error(`сторадж ${init.status}: ${text.slice(0, 200)}`);
  const { upload_url, file_url } = JSON.parse(text) as { upload_url: string; file_url: string };
  const put = await fetch(upload_url, { method: 'PUT', headers: { 'content-type': contentType }, body: readFileSync(path) });
  if (!put.ok) throw new Error(`загрузка ${put.status}`);
  return file_url;
}

function findMediaUrl(node: unknown, pattern: RegExp): string | null {
  if (!node || typeof node !== 'object') return null;
  for (const value of Object.values(node as Record<string, unknown>)) {
    if (typeof value === 'string' && value.startsWith('https://') && pattern.test(value)) return value;
    const nested = findMediaUrl(value, pattern);
    if (nested) return nested;
  }
  return null;
}

async function runJob(model: string, payload: unknown, key: string, pattern: RegExp, out: string): Promise<void> {
  const submit = await fetch(`https://queue.fal.run/${model}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', Authorization: `Key ${key}` },
    body: JSON.stringify(payload),
  });
  const body = await submit.text();
  if (!submit.ok) throw new Error(`${model} ${submit.status}: ${body.slice(0, 300)}`);
  const job = JSON.parse(body) as { request_id: string; status_url: string; response_url: string };
  // request_id на диск ДО поллинга: фоновую задачу может убить харнесс, а
  // задание провайдера продолжит считаться — по id результат забирается позже.
  writeFileSync(`${out}.request.json`, JSON.stringify(job, null, 2));
  for (let i = 0; i < 90; i += 1) {
    await new Promise((r) => setTimeout(r, 10000));
    const st = (await (await fetch(job.status_url, { headers: { Authorization: `Key ${key}` } })).json()) as { status?: string };
    if (st.status === 'COMPLETED') break;
    if (st.status === 'FAILED') throw new Error(`${model}: задание упало`);
  }
  const result = await (await fetch(job.response_url, { headers: { Authorization: `Key ${key}` } })).text();
  const url = findMediaUrl(JSON.parse(result), pattern);
  if (!url) throw new Error(`${model} не отдал результат: ${result.slice(0, 200)}`);
  writeFileSync(out, new Uint8Array(await (await fetch(url)).arrayBuffer()));
}

export default defineTool(
  {
    name: 'dub-clip',
    summary: 'Кладёт звук на готовый клип: губы под дорожку, атмосфера места по видео, сведение до вещательного уровня.',
    args: {
      clip: { about: 'исходный клип — абсолютный путь или от корня `webapp/`' },
      voice: { about: 'дорожка речи (mp3). Пусто — только атмосфера и сведение', default: '' },
      out: { about: 'куда положить озвученный клип' },
      lipsync: { about: 'двигать губы под дорожку. `no` — просто подложить звук', default: 'yes', values: ['yes', 'no'] },
      ambience: { about: 'сочинить атмосферу места ПО ВИДЕО и подмешать', default: 'yes', values: ['yes', 'no'] },
      'ambience-level': { about: 'громкость фона относительно голоса; 0,05 — «не тишина», 0,15 — двор слышен', default: String(DEFAULT_AMBIENCE_LEVEL) },
      'ambience-file': {
        about: 'готовая атмосфера (mp3) — переиспользовать вместо генерации. Фон места не меняется от правки реплики, а его пересочинение стоит минуты',
        default: '',
      },
      'ambience-hint': { about: 'что должно звучать: источники, а не настроение', default: 'quiet residential courtyard, sparrows, light wind, a car passing far away' },
    },
    env: {
      FAL_KEY: { about: 'ключ провайдера' },
      RUN_EPISODE_ID: { about: 'эпизод, на который списываются траты' },
    },
    reads: ['episodes'],
    writes: ['budget_log'],
    stations: [],
  },
  async ({ arg, env }) => {
    const episodeId = env('RUN_EPISODE_ID');
    const key = env('FAL_KEY');
    const clip = resolve(process.cwd(), arg('clip'));
    if (!existsSync(clip)) throw new Error(`клипа нет: ${clip}`);
    const outPath = resolve(process.cwd(), arg('out'));
    mkdirSync(dirname(outPath), { recursive: true });
    const work = mkdtempSync(join(tmpdir(), 'ss-dub-'));
    let spent = 0;

    try {
      const clipDuration = (await probeDurationSeconds(clip)) ?? 0;
      let video = clip;

      // 1) ГУБЫ — и ЗАЗОР, который обязан остаться немым.
      //
      // Липсинк обрезает клип по длине звука, поэтому дорожку раньше дотягивали
      // тишиной до всего клипа. Цена удобства (замер 28.08): рот двигался ПО
      // ТИШИНЕ 1,57–1,96 с на каждом клипе — «голос закончился, а рот говорит».
      //
      // Директор, 29.08: «не надо никогда генерить конец или начало ровно по
      // секунде голоса — человеку надо вдохнуть, набрать воздуха, собраться с
      // мыслями, поэтому зазор это хорошо». Зазор НУЖЕН — но он актёрский: в нём
      // человек молчит с закрытым ртом. Поэтому липсинк получает ТОЛЬКО окно
      // речи, а вдох и оседание берутся из ИСХОДНОГО клипа, где губ никто не
      // трогал. Треть зазора на вдох, остальное на оседание: входить в кадр
      // молча дольше, чем выходить, неестественно.
      const voice = arg('voice').trim() ? resolve(process.cwd(), arg('voice')) : null;
      // Склеенный клип идёт БЕЗ звука (голова и хвост режутся из немого исходника),
      // поэтому речь подаётся в сведение отдельным входом.
      let externalAudio: string | null = null;
      if (voice && arg('lipsync') === 'yes') {
        const voiceDuration = (await probeDurationSeconds(voice)) ?? 0;
        const gap = clipDuration - voiceDuration;
        const canSplice = gap > 0.6 && voiceDuration > 0.5;
        const leadIn = canSplice ? Math.min(1.5, Math.max(0.4, gap * 0.35)) : 0;
        const ENC = ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '17', '-pix_fmt', 'yuv420p', '-an'];

        let syncTarget = video;
        if (canSplice) {
          syncTarget = join(work, 'speech-window.mp4');
          await runFfmpeg(['-v', 'error', '-y', '-ss', leadIn.toFixed(3), '-i', video,
            '-t', voiceDuration.toFixed(3), ...ENC, syncTarget]);
          console.log(
            `зазор ${gap.toFixed(2)} с оставлен НЕМЫМ: вдох ${leadIn.toFixed(2)} с + ` +
              `оседание ${(gap - leadIn).toFixed(2)} с; липсинк получает только речь`,
          );
        }

        const synced = join(work, 'synced.mp4');
        await runJob(
          LIPSYNC_MODEL,
          { video_url: await upload(syncTarget, 'clip.mp4', 'video/mp4', key), audio_url: await upload(voice, 'voice.mp3', 'audio/mpeg', key) },
          key,
          /\.(mp4|webm)/,
          synced,
        );
        spent += LIPSYNC_COST;
        console.log(`губы сведены · $${LIPSYNC_COST.toFixed(2)}`);

        if (canSplice) {
          const head = join(work, 'head.mp4');
          const tail = join(work, 'tail.mp4');
          await runFfmpeg(['-v', 'error', '-y', '-i', video, '-t', leadIn.toFixed(3), ...ENC, head]);
          await runFfmpeg(['-v', 'error', '-y', '-ss', (leadIn + voiceDuration).toFixed(3), '-i', video, ...ENC, tail]);
          // Склейка ФИЛЬТРОМ, а не демуксером: липсинк возвращает клип со СВОИМИ
          // размером и частотой кадров, а concat-демуксер требует совпадения до
          // пикселя и молча падает кодом 69, когда они разошлись. Приводим все три
          // куска к параметрам ИСХОДНОГО клипа — он и есть эталон кадра.
          const probe = (await runFfprobe([
            '-v', 'error', '-select_streams', 'v:0',
            '-show_entries', 'stream=width,height,r_frame_rate',
            '-of', 'default=nw=1', clip,
          ])) ?? '';
          const w = /width=(d+)/.exec(probe)?.[1] ?? '720';
          const h = /height=(d+)/.exec(probe)?.[1] ?? '1280';
          const fps = /r_frame_rate=([d/]+)/.exec(probe)?.[1] ?? '24';
          const norm = (i: number) =>
            `[${i}:v]scale=${w}:${h},setsar=1,fps=${fps},format=yuv420p[v${i}]`;
          const spliced = join(work, 'spliced.mp4');
          await runFfmpeg([
            '-v', 'error', '-y', '-i', head, '-i', synced, '-i', tail,
            '-filter_complex',
            `${norm(0)};${norm(1)};${norm(2)};[v0][v1][v2]concat=n=3:v=1:a=0[v]`,
            '-map', '[v]', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '17',
            '-pix_fmt', 'yuv420p', '-an', spliced,
          ]);
          video = spliced;

          // Дорожка для СВЕДЕНИЯ ложится со смещением вдоха — иначе звук разъедется
          // с губами ровно на длину зазора, который мы только что спасли.
          const shifted = join(work, 'voice-shifted.mp3');
          const ms = Math.round(leadIn * 1000);
          await runFfmpeg(['-v', 'error', '-y', '-i', voice, '-af',
            `adelay=${ms}|${ms},apad=whole_dur=${clipDuration.toFixed(2)}`,
            '-c:a', 'libmp3lame', '-q:a', '2', shifted]);
          externalAudio = shifted;
        } else {
          video = synced;
        }
      }

      // 2) АТМОСФЕРА. Вход — техзадание: показываем ТОЛЬКО то, что должно
      // звучать. Верхняя полоса кадра, где говорящего рта нет ни в одном моменте.
      let ambience: string | null = null;
      const reuse = arg('ambience-file').trim();
      if (reuse) {
        // Атмосфера места от правки РЕПЛИКИ не меняется. Пересочинять её на
        // каждой итерации — минуты ожидания за один и тот же результат
        // (Директор, 27.08: «первый раз она сделала за минуту, теперь десять»).
        ambience = resolve(process.cwd(), reuse);
        if (!existsSync(ambience)) throw new Error(`атмосферы нет: ${ambience}`);
        console.log(`атмосфера взята готовой: ${ambience} · $0`);
      } else if (arg('ambience') === 'yes') {
        const strip = join(work, 'strip.mp4');
        await runFfmpeg(['-v', 'error', '-y', '-i', clip, '-vf', 'crop=iw:ih*0.22:0:0', '-an', strip]);
        const ambienceClip = join(work, 'ambience.mp4');
        await runJob(AMBIENCE_MODEL, { video_url: await upload(strip, 'strip.mp4', 'video/mp4', key), prompt: arg('ambience-hint') }, key, /\.(mp4|wav|mp3)/, ambienceClip);
        ambience = join(work, 'ambience.mp3');
        await runFfmpeg(['-v', 'error', '-y', '-i', ambienceClip, '-vn', '-c:a', 'libmp3lame', '-q:a', '2', ambience]);
        spent += AMBIENCE_COST;
        // Кладём РЯДОМ с результатом: следующая правка реплики возьмёт её
        // готовой через --ambience-file и не будет ждать провайдера.
        const keep = outPath.replace(/.[^.]+$/, '.ambience.mp3');
        await runFfmpeg(['-v', 'error', '-y', '-i', ambience, '-c', 'copy', keep]);
        console.log(`атмосфера сочинена по видео · ${AMBIENCE_COST.toFixed(2)} · сохранена: ${keep}`);
        console.log(`  следующая правка реплики: --ambience-file ${keep} (бесплатно и мгновенно)`);
      }

      // 3) СВЕДЕНИЕ. Без loudnorm/48k/стерео файл «есть, но на телефоне молчит».
      const level = Number(arg('ambience-level'));
      const args: string[] = ['-v', 'error', '-y', '-i', video];
      if (externalAudio) args.push('-i', externalAudio);
      if (ambience) args.push('-i', ambience);
      // Речь — вход 0 (звук внутри клипа) или вход 1 (склеенный клип нем).
      const vLabel = externalAudio ? '1:a' : '0:a';
      const aLabel = externalAudio ? '2:a' : '1:a';
      const filter = ambience
        ? `[${vLabel}]aresample=48000[a0];[${aLabel}]aresample=48000,highpass=f=90,volume=${level}[a1];[a0][a1]amix=inputs=2:duration=first:normalize=0,loudnorm=I=-16:TP=-1.5:LRA=11,aformat=channel_layouts=stereo[a]`
        : `[${vLabel}]aresample=48000,loudnorm=I=-16:TP=-1.5:LRA=11,aformat=channel_layouts=stereo[a]`;
      args.push('-filter_complex', filter, '-map', '0:v', '-map', '[a]',
        '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-pix_fmt', 'yuv420p',
        '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2', '-shortest', '-movflags', '+faststart', outPath);
      await runFfmpeg(args);

      if (spent > 0) {
        await recordCost(sb as never, {
          jobId: null, episodeId, agentId: 'DIRECT-RUN' as never, apiProvider: 'fal_ai',
          modelOrTier: 'sync-lipsync/v3 + thinksound', operation: 'clip_dubbing', costUsd: spent,
        });
      }

      // Приёмка звука — числом. «Слышно» без замера приёмкой не является.
      const check = await runFfmpeg(['-hide_banner', '-nostats', '-i', outPath, '-af', 'volumedetect', '-f', 'null', '-']);
      const mean = /mean_volume:\s*(-?[\d.]+) dB/.exec(check);
      console.log(`OK ${outPath} · уровень ${mean?.[1] ?? '?'} dB · $${spent.toFixed(2)} · ledger ok`);
      if (mean && Number(mean[1]) < -25) {
        console.log('ВНИМАНИЕ: средний ниже −25 dB — на телефоне будет тихо или ничего. Проверь исходную дорожку.');
      }
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  },
);
