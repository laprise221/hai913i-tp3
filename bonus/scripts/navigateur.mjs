/**
 * Un navigateur piloté, sans dépendance : Chromium (ou Chrome) en mode sans
 * tête, commandé par le protocole Chrome DevTools sur une WebSocket.
 *
 * <p>Pourquoi pas Playwright ou Puppeteer : ils ajouteraient des centaines de
 * mégaoctets de dépendances pour cliquer quatre boutons. Node 22 fournit
 * `WebSocket` et `fetch` ; c'est assez.</p>
 *
 * <p>Le binaire est cherché dans cet ordre : la variable d'environnement
 * CHROME, puis google-chrome, chromium, chromium-browser sur le PATH, puis
 * le cache de Playwright s'il existe.</p>
 */
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

/** Trouve un binaire Chromium ou Chrome, ou lève une erreur explicite. */
export function trouverChrome() {
  if (process.env.CHROME) return process.env.CHROME;
  const noms = process.platform === 'win32'
    ? []
    : ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser'];
  for (const nom of noms) {
    const r = spawnSync('which', [nom], { encoding: 'utf8' });
    if (r.status === 0 && r.stdout.trim()) return r.stdout.trim();
  }
  const fixes = [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ];
  for (const f of fixes) if (fs.existsSync(f)) return f;
  const cache = path.join(os.homedir(), '.cache', 'ms-playwright');
  if (fs.existsSync(cache)) {
    for (const d of fs.readdirSync(cache).filter((n) => n.startsWith('chromium-')).sort().reverse()) {
      const c = path.join(cache, d, 'chrome-linux64', 'chrome');
      if (fs.existsSync(c)) return c;
    }
  }
  throw new Error(
    'aucun Chromium/Chrome trouve : indiquez son chemin dans la variable CHROME',
  );
}

/**
 * Lance le navigateur et ouvre une page vide pilotable.
 *
 * @returns {Promise<{page: Page, fermer: () => Promise<void>}>}
 */
export async function lancerNavigateur({ port = 9333 } = {}) {
  const profil = fs.mkdtempSync(path.join(os.tmpdir(), 'velos-chrome-'));
  const proc = spawn(trouverChrome(), [
    '--headless=new',
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profil}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-gpu',
    //  Ubuntu 23.10+ interdit par AppArmor les espaces de noms dont le bac à
    //  sable de Chromium a besoin : sans cette option, il s'arrête net. La
    //  page pilotée n'est que l'application locale (localhost:4200).
    '--no-sandbox',
    '--window-size=1280,1000',
    'about:blank',
  ], { stdio: 'ignore' });

  let cibles = null;
  for (let i = 0; i < 60 && !cibles; i += 1) {
    await dormir(250);
    try {
      const r = await fetch(`http://127.0.0.1:${port}/json/list`);
      const liste = await r.json();
      cibles = liste.find((c) => c.type === 'page') ? liste : null;
    } catch { /* pas encore prêt */ }
  }
  if (!cibles) {
    proc.kill();
    throw new Error('le navigateur ne repond pas sur son port de debogage');
  }
  const page = await Page.ouvrir(cibles.find((c) => c.type === 'page').webSocketDebuggerUrl);
  return {
    page,
    fermer: async () => {
      page.fermer();
      proc.kill();
      await dormir(300);
      fs.rmSync(profil, { recursive: true, force: true });
    },
  };
}

/** Une page, et le minimum du protocole DevTools dont les scénarios ont besoin. */
export class Page {
  #ws;
  #suivant = 1;
  #attentes = new Map();
  /** Toutes les lignes de console, dans l'ordre : { niveau, texte }. */
  console = [];

  static async ouvrir(url) {
    const page = new Page();
    page.#ws = new WebSocket(url);
    await new Promise((ok, ko) => {
      page.#ws.onopen = ok;
      page.#ws.onerror = ko;
    });
    page.#ws.onmessage = (m) => page.#recevoir(JSON.parse(m.data));
    await page.envoyer('Runtime.enable');
    await page.envoyer('Page.enable');
    return page;
  }

  #recevoir(msg) {
    if (msg.id && this.#attentes.has(msg.id)) {
      const { ok, ko } = this.#attentes.get(msg.id);
      this.#attentes.delete(msg.id);
      if (msg.error) ko(new Error(msg.error.message));
      else ok(msg.result);
    } else if (msg.method === 'Runtime.consoleAPICalled') {
      const texte = msg.params.args.map((a) => a.value ?? a.description ?? '').join(' ');
      this.console.push({ niveau: msg.params.type, texte });
    }
  }

  envoyer(method, params = {}) {
    const id = this.#suivant++;
    this.#ws.send(JSON.stringify({ id, method, params }));
    return new Promise((ok, ko) => this.#attentes.set(id, { ok, ko }));
  }

  /** Évalue une expression dans la page et rend sa valeur. */
  async evaluer(expression) {
    const r = await this.envoyer('Runtime.evaluate', {
      expression, returnByValue: true, awaitPromise: true,
    });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.text);
    return r.result.value;
  }

  async aller(url) {
    await this.envoyer('Page.navigate', { url });
  }

  /** Attend qu'une expression devienne vraie. */
  async attendre(expression, { secondes = 20, quoi = expression } = {}) {
    for (let i = 0; i < secondes * 10; i += 1) {
      try {
        if (await this.evaluer(expression)) return;
      } catch { /* page en cours de chargement */ }
      await dormir(100);
    }
    throw new Error(`delai depasse en attendant : ${quoi}`);
  }

  /** Capture d'écran PNG de la page entière. */
  async capture(fichier) {
    const { data } = await this.envoyer('Page.captureScreenshot', {
      format: 'png', captureBeyondViewport: true,
    });
    fs.writeFileSync(fichier, Buffer.from(data, 'base64'));
  }

  fermer() {
    this.#ws.close();
  }
}
