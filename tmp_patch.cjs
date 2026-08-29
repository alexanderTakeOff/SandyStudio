const fs=require('fs');
const p='webapp/scripts/run/dub-clip.ts';
let s=fs.readFileSync(p,'utf8');
function rep(o,n){
  const c=s.split(o).length-1;
  if(c!==1){console.error('miss('+c+'): '+o.slice(0,70));process.exit(1);}
  s=s.replace(o,n);
}
rep("import { runFfmpeg, probeDurationSeconds } from '../../lib/providers/ffmpeg-stitch';",
    "import { runFfmpeg, probeDurationSeconds, runFfprobe } from '../../lib/providers/ffmpeg-stitch';");
const oldSplice = `          const listPath = join(work, 'parts.txt');
          writeFileSync(
            listPath,
            [head, synced, tail].map((f) => \`file '\${f.replace(/\\/g, '/')}'\`).join('\n'),
            'utf8',
          );
          const spliced = join(work, 'spliced.mp4');
          await runFfmpeg(['-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', listPath, ...ENC, spliced]);
          video = spliced;`;
const newSplice = `          // Склейка ФИЛЬТРОМ, а не демуксером: липсинк возвращает клип со СВОИМИ
          // размером и частотой кадров, а concat-демуксер требует совпадения до
          // пикселя и молча падает кодом 69, если они разошлись. Приводим все три
          // куска к параметрам ИСХОДНОГО клипа — он и есть эталон кадра.
          const probe = (await runFfprobe([
            '-v', 'error', '-select_streams', 'v:0',
            '-show_entries', 'stream=width,height,r_frame_rate',
            '-of', 'default=nw=1', clip,
          ])) ?? '';
          const w = /width=(\d+)/.exec(probe)?.[1] ?? '720';
          const h = /height=(\d+)/.exec(probe)?.[1] ?? '1280';
          const fps = /r_frame_rate=(\d+(?:\/\d+)?)/.exec(probe)?.[1] ?? '24';
          const norm = (i: number) =>
            \`[\${i}:v]scale=\${w}:\${h},setsar=1,fps=\${fps},format=yuv420p[v\${i}]\`;
          const spliced = join(work, 'spliced.mp4');
          await runFfmpeg([
            '-v', 'error', '-y', '-i', head, '-i', synced, '-i', tail,
            '-filter_complex',
            \`\${norm(0)};\${norm(1)};\${norm(2)};[v0][v1][v2]concat=n=3:v=1:a=0[v]\`,
            '-map', '[v]', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '17',
            '-pix_fmt', 'yuv420p', '-an', spliced,
          ]);
          video = spliced;`;
rep(oldSplice, newSplice);
fs.writeFileSync(p,s,'utf8');console.log('склейка фильтром');
