// Performance counter, shown with F3: frame rate, frame time, draw calls,
// triangles, the quality the automatic mode settled on, and the batches.

const fmt = (n) => (n >= 1e6 ? (n / 1e6).toFixed(1).replace('.', ',') + ' M' : n >= 1e3 ? Math.round(n / 1e3) + ' k' : String(n));

export class PerfOverlay {
  constructor(game) {
    this.game = game;
    this.el = document.createElement('div');
    this.el.id = 'perf';
    this.el.style.cssText = 'position:fixed;top:8px;left:8px;z-index:50;padding:6px 9px;border-radius:6px;background:rgba(0,0,0,.62);color:#e8f0e8;font:12px/1.45 ui-monospace,Menlo,Consolas,monospace;white-space:pre;pointer-events:none;display:none';
    document.body.appendChild(this.el);
    this.on = false;
    this.t = 0; this.n = 0; this.worst = 0; this.cpu = 0;
    addEventListener('keydown', (e) => {
      if (e.code !== 'F3') return;
      e.preventDefault();
      this.on = !this.on;
      this.el.style.display = this.on ? 'block' : 'none';
    });
  }

  frame(dt) {
    if (!this.on || dt > 1) return;
    this.t += dt; this.n++; this.worst = Math.max(this.worst, dt); this.cpu += this.game.cpuT || 0;
    if (this.t < 0.5) return;
    const g = this.game, gfx = g.gfx, info = g.renderer.info, b = gfx.batcher.stats();
    const fps = this.n / this.t, ms = (this.t / this.n) * 1000;
    const mode = gfx.mode === 'auto' ? `auto → ${gfx.quality} ${Math.round(gfx.scale * 100)} %` : gfx.quality;
    this.el.textContent = `${fps.toFixed(0)} i/s  ${ms.toFixed(1)} ms (pire ${(this.worst * 1000).toFixed(0)} ms)  processeur ${(this.cpu / this.n * 1000).toFixed(1)} ms\n` +
      `${info.render.calls} appels  ${fmt(info.render.triangles)} triangles\n` +
      `qualité ${mode}  ×${(g.gfx.renderPR || g.renderer.getPixelRatio()).toFixed(2)}${g.gfx.sharpen && g.gfx.sharpen.enabled ? ` → écran ×${g.renderer.getPixelRatio().toFixed(2)}` : ''}\n` +
      `lots ${b.batches} (${b.instances} objets)  textures ${info.memory.textures}  géométries ${info.memory.geometries}\n` +
      gfx.gpu.replace(/^ANGLE \(|\)$/g, '').slice(0, 70);
    this.t = 0; this.n = 0; this.worst = 0; this.cpu = 0;
  }
}
