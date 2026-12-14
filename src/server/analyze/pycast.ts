// Python cast detector (python/cast.py): classical OpenCV + scikit-learn, no AI models.
// Finds every character across the whole clip and groups sightings into identities.
// Optional: when Python or its packages are missing the studio falls back to the Node reader.
import { spawn } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import { FFMPEG } from '../pipeline';

export interface PyCharacter {
  id: string; file: string; sightings: number; seconds: number; first: number; last: number; t: number;
  box: [number, number, number, number]; colors: string[]; heightRatio: number;
  /** measured over every sighting: share with glasses / with a dark fringe under the hair zone, and the true colours */
  traits: { glasses: number; bangs: number; skin: string; hair: string; outfit: string };
  /** the clearest sightings from different moments (cut-outs) */
  shots: { file: string; t: number; box: [number, number, number, number]; heightRatio: number }[];
}
export interface PyCast { ok: boolean; frames: number; sightings: number; characters: PyCharacter[] }

const SCRIPT = path.resolve(process.cwd(), 'python', 'cast.py');
const attempts: [string, string[]][] = process.platform === 'win32'
  ? [['py', ['-3']], ['python', []], ['python3', []]]
  : [['python3', []], ['python', []]];

function run(cmd: string, pre: string[], args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, [...pre, ...args], { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '';
    p.stdout.on('data', (d) => (out += d)); p.stderr.on('data', (d) => (err += d));
    p.on('error', reject);
    p.on('close', (code) => (code === 0 ? resolve(out) : reject(new Error(err.split('\n').filter(Boolean).slice(-2).join(' ') || `exit ${code}`))));
  });
}

/** null when Python/OpenCV is not available (the caller then uses the Node reader) */
export async function detectCast(video: string, outDir: string): Promise<PyCast | null> {
  if (!fs.existsSync(SCRIPT)) return null;
  fs.mkdirSync(outDir, { recursive: true });
  for (const [cmd, pre] of attempts) {
    try {
      const out = await run(cmd, pre, [SCRIPT, video, outDir, '--ffmpeg', FFMPEG]);
      return JSON.parse(out) as PyCast;
    } catch { /* try the next interpreter */ }
  }
  return null;
}
