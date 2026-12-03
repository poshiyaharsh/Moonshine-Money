import type { MapConfig, PoiType } from './types';

const POI_HEX: Record<PoiType, string> = {
  home_cellar: '#6ea864',
  farm_still: '#87b849',
  warehouse: '#d99b38',
  speakeasy: '#c9527a',
  front_business: '#52a5c9',
  police_station: '#4c78d1',
  supplier: '#c97b38',
  dead_drop: '#9b59b6',
  rival_hideout: '#d94545',
  checkpoint: '#e6c84f'
};

/**
 * Top-down 2D canvas minimap color-coded by district with roads, buildings, POIs, and player arrow.
 */
export class MiniMap {
  public readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private visible = true;
  private waypoint: { x: number; z: number } | null = null;
  private routePath: Array<{ x: number; z: number }> = [];

  /**
   * Creates and mounts the top-right minimap canvas for the given MapConfig.
   */
  constructor(
    parent: HTMLElement,
    private readonly config: MapConfig,
    private readonly pixelSize = 230,
    onMapClick?: (worldPos: { x: number; z: number }) => void
  ) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = pixelSize;
    this.canvas.height = pixelSize;
    this.canvas.style.position = 'fixed';
    this.canvas.style.top = '14px';
    this.canvas.style.right = '14px';
    this.canvas.style.border = '2px solid #b88b4a';
    this.canvas.style.borderRadius = '4px';
    this.canvas.style.background = '#14100c';
    this.canvas.style.boxShadow = '0 6px 20px rgba(0,0,0,0.6)';
    this.canvas.style.zIndex = '16';
    this.canvas.style.cursor = 'crosshair';
    parent.appendChild(this.canvas);

    if (onMapClick) {
      this.canvas.addEventListener('click', (e) => {
        e.stopPropagation();
        const rect = this.canvas.getBoundingClientRect();
        const half = this.config.size * 0.5;
        const wx = ((e.clientX - rect.left) / this.pixelSize) * this.config.size - half;
        const wz = ((e.clientY - rect.top) / this.pixelSize) * this.config.size - half;
        onMapClick({ x: wx, z: wz });
      });
    }

    const ctx = this.canvas.getContext('2d');
    if (!ctx) throw new Error('Could not initialize 2D context for MiniMap');
    this.ctx = ctx;
  }

  /**
   * Updates the active waypoint and A* route line drawn on the minimap.
   */
  setRoute(waypoint: { x: number; z: number } | null, path: Array<{ x: number; z: number }>): void {
    this.waypoint = waypoint;
    this.routePath = path;
  }

  /**
   * Toggles minimap visibility (bound to M key).
   */
  toggle(): boolean {
    this.visible = !this.visible;
    this.canvas.style.display = this.visible ? 'block' : 'none';
    return this.visible;
  }

  /**
   * Renders the full city overview and the player's directional arrow.
   */
  render(playerX: number, playerZ: number, playerYaw: number): void {
    if (!this.visible) return;
    const ctx = this.ctx;
    const s = this.pixelSize;
    const half = this.config.size * 0.5;
    const toPx = (v: number) => ((v + half) / this.config.size) * s;
    const scale = s / this.config.size;

    ctx.clearRect(0, 0, s, s);

    // 1. Districts
    for (const d of this.config.districts) {
      const x = toPx(d.bounds.minX);
      const y = toPx(d.bounds.minZ);
      const w = (d.bounds.maxX - d.bounds.minX) * scale;
      const h = (d.bounds.maxZ - d.bounds.minZ) * scale;
      ctx.fillStyle = d.minimapColor;
      ctx.globalAlpha = 0.72;
      ctx.fillRect(x, y, w, h);
    }
    ctx.globalAlpha = 1;

    // 2. River & Southern Bay
    ctx.fillStyle = this.config.river.waterColor;
    ctx.fillRect(
      0,
      toPx(this.config.river.zCenter - this.config.river.width * 0.5),
      s,
      this.config.river.width * scale
    );
    ctx.fillRect(0, toPx(255), s, 45 * scale);

    // 3. Roads
    for (const r of this.config.roads) {
      ctx.strokeStyle = r.kind === 'paved' ? '#2a2a2e' : '#7d6245';
      ctx.lineWidth = Math.max(1.5, r.width * scale);
      ctx.beginPath();
      r.points.forEach((pt, idx) => {
        const px = toPx(pt.x);
        const py = toPx(pt.z);
        if (idx === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.stroke();
    }

    // 4. Bridges
    ctx.fillStyle = '#9ea4ab';
    for (const b of this.config.river.bridges) {
      ctx.fillRect(
        toPx(b.x - b.width * 0.5),
        toPx(b.z - b.length * 0.5),
        Math.max(3, b.width * scale),
        Math.max(4, b.length * scale)
      );
    }

    // 5. Building footprints
    ctx.fillStyle = 'rgba(20, 16, 12, 0.75)';
    for (const lot of this.config.buildingLots) {
      ctx.fillRect(
        toPx(lot.x - lot.width * 0.5),
        toPx(lot.z - lot.depth * 0.5),
        Math.max(2, lot.width * scale),
        Math.max(2, lot.depth * scale)
      );
    }

    // 6. POI markers
    for (const poi of this.config.pois) {
      ctx.fillStyle = POI_HEX[poi.type] ?? '#ffffff';
      ctx.beginPath();
      ctx.arc(toPx(poi.position.x), toPx(poi.position.z), 3.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // 6b. Active route & waypoint
    if (this.routePath.length > 1) {
      ctx.strokeStyle = '#ffd166';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      this.routePath.forEach((pt, idx) => {
        if (idx === 0) ctx.moveTo(toPx(pt.x), toPx(pt.z));
        else ctx.lineTo(toPx(pt.x), toPx(pt.z));
      });
      ctx.stroke();
    }
    if (this.waypoint) {
      ctx.strokeStyle = '#ffd166';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(toPx(this.waypoint.x), toPx(this.waypoint.z), 5, 0, Math.PI * 2);
      ctx.stroke();
    }

    // 7. Player directional arrow
    const px = toPx(playerX);
    const py = toPx(playerZ);
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(-playerYaw);
    ctx.fillStyle = '#fff5d6';
    ctx.strokeStyle = '#14100c';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(0, -7);
    ctx.lineTo(5, 5);
    ctx.lineTo(0, 2);
    ctx.lineTo(-5, 5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
}
