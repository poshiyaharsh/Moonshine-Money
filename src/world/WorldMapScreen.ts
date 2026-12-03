import type { EventBus } from '../core/EventBus';
import type { DistrictId, MapConfig, PoiConfig, PoiType, Vec2 } from './types';

const POI_META: Record<PoiType, { color: string; icon: string; label: string; safeFastTravel: boolean }> = {
  home_cellar: { color: '#6ea864', icon: 'H', label: 'Home Cellar', safeFastTravel: true },
  farm_still: { color: '#87b849', icon: 'S', label: 'Farm Still', safeFastTravel: true },
  warehouse: { color: '#d99b38', icon: 'W', label: 'Warehouse', safeFastTravel: true },
  speakeasy: { color: '#c9527a', icon: '★', label: 'Speakeasy', safeFastTravel: false },
  front_business: { color: '#52a5c9', icon: '$', label: 'Front Business', safeFastTravel: true },
  police_station: { color: '#4c78d1', icon: 'P', label: 'Police Station', safeFastTravel: false },
  supplier: { color: '#c97b38', icon: 'B', label: 'Supplier', safeFastTravel: false },
  dead_drop: { color: '#9b59b6', icon: 'D', label: 'Dead Drop', safeFastTravel: false },
  rival_hideout: { color: '#d94545', icon: '!', label: 'Rival Hideout', safeFastTravel: false },
  checkpoint: { color: '#e6c84f', icon: 'C', label: 'Checkpoint', safeFastTravel: false }
};

/**
 * Full-screen interactive 1920s city map (toggled with M) supporting pan, zoom,
 * fog-of-war, district toggles, clickable POIs, A* route lines, and fast travel.
 */
export class WorldMapScreen {
  public readonly overlay: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly infoEl: HTMLElement;
  private readonly tooltipEl: HTMLElement;

  private open = false;
  private zoom = 1.15;
  private panX = 0;
  private panZ = 0;
  private dragging = false;
  private dragMoved = false;
  private lastMouseX = 0;
  private lastMouseY = 0;

  private readonly discoveredDistricts = new Set<DistrictId>(['downtown', 'working_class']);
  private readonly enabledDistricts = new Set<DistrictId>();
  private selectedPoi: PoiConfig | null = null;
  private hoveredPoi: PoiConfig | null = null;
  private activeWaypoint: Vec2 | null = null;
  private activePath: Vec2[] = [];

  /**
   * Builds and mounts the full-screen interactive map modal.
   */
  constructor(
    parent: HTMLElement,
    private readonly config: MapConfig,
    private readonly bus: EventBus,
    private readonly onFastTravel: (poi: PoiConfig) => void
  ) {
    for (const d of config.districts) {
      this.enabledDistricts.add(d.id);
    }

    this.overlay = document.createElement('div');
    this.overlay.style.cssText =
      'position:fixed;inset:0;background:rgba(12,9,6,0.92);display:none;z-index:40;padding:20px;gap:16px;';

    this.overlay.innerHTML = `
      <div style="display:flex;width:100%;height:100%;gap:16px;">
        <div style="position:relative;flex:1;border:2px solid #b88b4a;border-radius:6px;overflow:hidden;background:#16110d;">
          <canvas id="full-map-canvas" style="width:100%;height:100%;display:block;cursor:grab;"></canvas>
          <div id="map-tooltip" style="position:fixed;pointer-events:none;background:#1d1610;border:1px solid #b88b4a;padding:4px 8px;font-size:12px;border-radius:3px;display:none;z-index:50;"></div>
        </div>
        <div style="width:300px;background:#1b140e;border:2px solid #b88b4a;border-radius:6px;padding:14px;display:flex;flex-direction:column;gap:10px;overflow-y:auto;">
          <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid rgba(184,139,74,0.35);padding-bottom:8px;">
            <strong style="color:#e29b38;font-size:16px;">Harlow Bay Map</strong>
            <button class="btn" id="close-full-map">Close [M]</button>
          </div>
          <div style="font-size:12px;color:#bba98b;">Drag to pan • Wheel to zoom • Click POI or ground to set A* waypoint • Right-click safe POI to Fast Travel</div>
          <div id="map-poi-info" style="font-size:13px;background:#120d09;border:1px solid rgba(184,139,74,0.35);padding:10px;border-radius:4px;">
            Select a POI marker to inspect or fast travel.
          </div>
          <div style="font-size:12px;color:#e29b38;text-transform:uppercase;letter-spacing:0.05em;">Districts (Fog-of-War)</div>
          <div id="map-district-toggles" style="display:flex;flex-direction:column;gap:4px;font-size:12px;"></div>
          <div style="font-size:12px;color:#e29b38;text-transform:uppercase;letter-spacing:0.05em;margin-top:4px;">Legend</div>
          <div id="map-legend" style="display:grid;grid-template-columns:1fr 1fr;gap:4px;font-size:11px;"></div>
        </div>
      </div>
    `;

    parent.appendChild(this.overlay);
    this.canvas = this.overlay.querySelector('#full-map-canvas') as HTMLCanvasElement;
    this.ctx = this.canvas.getContext('2d')!;
    this.infoEl = this.overlay.querySelector('#map-poi-info') as HTMLElement;
    this.tooltipEl = this.overlay.querySelector('#map-tooltip') as HTMLElement;

    this.overlay.querySelector('#close-full-map')?.addEventListener('click', () => this.setOpen(false));
    this.populateSidebar();
    this.bindCanvasEvents();
  }

  /**
   * Marks a district as explored, clearing its fog-of-war dim overlay.
   */
  discoverDistrict(id: DistrictId): void {
    this.discoveredDistricts.add(id);
  }

  /**
   * Returns true while the full-screen map is open.
   */
  isOpen(): boolean {
    return this.open;
  }

  /**
   * Opens or closes the full-screen map.
   */
  setOpen(open: boolean): void {
    this.open = open;
    this.overlay.style.display = open ? 'block' : 'none';
    if (!open) {
      this.tooltipEl.style.display = 'none';
    } else {
      this.resizeCanvas();
    }
  }

  /**
   * Updates the active waypoint and A* path shown on the map.
   */
  setWaypoint(pos: Vec2, path: Vec2[]): void {
    this.activeWaypoint = pos;
    this.activePath = path;
  }

  /**
   * Renders the interactive map view centered on pan/zoom with player position & route.
   */
  render(playerX: number, playerZ: number, playerYaw: number): void {
    if (!this.open) return;
    this.resizeCanvas();

    const ctx = this.ctx;
    const w = this.canvas.width;
    const h = this.canvas.height;
    ctx.clearRect(0, 0, w, h);

    const scale = (Math.min(w, h) / this.config.size) * this.zoom;
    const toScreenX = (wx: number) => w * 0.5 + (wx - this.panX) * scale;
    const toScreenY = (wz: number) => h * 0.5 + (wz - this.panZ) * scale;

    // 1. Districts + Fog of War
    for (const d of this.config.districts) {
      if (!this.enabledDistricts.has(d.id)) continue;
      const x = toScreenX(d.bounds.minX);
      const y = toScreenY(d.bounds.minZ);
      const dw = (d.bounds.maxX - d.bounds.minX) * scale;
      const dh = (d.bounds.maxZ - d.bounds.minZ) * scale;

      ctx.fillStyle = d.minimapColor;
      ctx.globalAlpha = this.discoveredDistricts.has(d.id) ? 0.65 : 0.22;
      ctx.fillRect(x, y, dw, dh);
      ctx.globalAlpha = 1;

      ctx.strokeStyle = 'rgba(242,228,201,0.22)';
      ctx.strokeRect(x, y, dw, dh);

      ctx.fillStyle = this.discoveredDistricts.has(d.id) ? '#f2e4c9' : '#8a7c68';
      ctx.font = '12px Georgia, serif';
      ctx.fillText(d.name, x + 8, y + 18);
    }

    // 2. River & Harbor Bay
    ctx.fillStyle = this.config.river.waterColor;
    ctx.fillRect(
      toScreenX(-this.config.size * 0.5),
      toScreenY(this.config.river.zCenter - this.config.river.width * 0.5),
      this.config.size * scale,
      this.config.river.width * scale
    );
    ctx.fillRect(
      toScreenX(-this.config.size * 0.5),
      toScreenY(255),
      this.config.size * scale,
      45 * scale
    );

    // 3. Roads
    for (const r of this.config.roads) {
      ctx.strokeStyle = r.kind === 'paved' ? '#2c2c31' : '#7d6245';
      ctx.lineWidth = Math.max(2, r.width * scale);
      ctx.beginPath();
      r.points.forEach((pt, idx) => {
        const sx = toScreenX(pt.x);
        const sy = toScreenY(pt.z);
        if (idx === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      });
      ctx.stroke();
    }

    // 4. Bridges
    ctx.fillStyle = '#adb5bd';
    for (const b of this.config.river.bridges) {
      ctx.fillRect(
        toScreenX(b.x - b.width * 0.5),
        toScreenY(b.z - b.length * 0.5),
        Math.max(4, b.width * scale),
        Math.max(5, b.length * scale)
      );
    }

    // 5. Building footprints
    ctx.fillStyle = 'rgba(18, 14, 10, 0.72)';
    for (const lot of this.config.buildingLots) {
      if (!this.enabledDistricts.has(lot.district)) continue;
      ctx.fillRect(
        toScreenX(lot.x - lot.width * 0.5),
        toScreenY(lot.z - lot.depth * 0.5),
        Math.max(2, lot.width * scale),
        Math.max(2, lot.depth * scale)
      );
    }

    // 6. Active A* Route Line & Waypoint Pin
    if (this.activePath.length > 1) {
      ctx.strokeStyle = '#ffd166';
      ctx.lineWidth = 2.6;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      this.activePath.forEach((pt, i) => {
        const sx = toScreenX(pt.x);
        const sy = toScreenY(pt.z);
        if (i === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      });
      ctx.stroke();
      ctx.setLineDash([]);
    }

    if (this.activeWaypoint) {
      const wx = toScreenX(this.activeWaypoint.x);
      const wy = toScreenY(this.activeWaypoint.z);
      ctx.strokeStyle = '#ffd166';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(wx, wy, 9, 0, Math.PI * 2);
      ctx.stroke();
    }

    // 7. Clickable POI icons
    for (const poi of this.config.pois) {
      if (!this.enabledDistricts.has(poi.district)) continue;
      const meta = POI_META[poi.type];
      const sx = toScreenX(poi.position.x);
      const sy = toScreenY(poi.position.z);
      const isSelected = this.selectedPoi?.id === poi.id;
      const isHovered = this.hoveredPoi?.id === poi.id;

      ctx.fillStyle = meta.color;
      ctx.beginPath();
      ctx.arc(sx, sy, isSelected || isHovered ? 10 : 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = isSelected ? '#ffffff' : '#120d09';
      ctx.lineWidth = isSelected ? 2.5 : 1.5;
      ctx.stroke();

      ctx.fillStyle = '#120d09';
      ctx.font = 'bold 10px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(meta.icon, sx, sy);
    }
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';

    // 8. Player arrow
    const px = toScreenX(playerX);
    const py = toScreenY(playerZ);
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(-playerYaw);
    ctx.fillStyle = '#fff5d6';
    ctx.strokeStyle = '#120d09';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, -9);
    ctx.lineTo(6, 6);
    ctx.lineTo(0, 3);
    ctx.lineTo(-6, 6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  private resizeCanvas(): void {
    const rect = this.canvas.parentElement?.getBoundingClientRect();
    if (!rect) return;
    if (this.canvas.width !== Math.floor(rect.width) || this.canvas.height !== Math.floor(rect.height)) {
      this.canvas.width = Math.max(300, Math.floor(rect.width));
      this.canvas.height = Math.max(300, Math.floor(rect.height));
    }
  }

  private screenToWorld(clientX: number, clientY: number): Vec2 {
    const rect = this.canvas.getBoundingClientRect();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    const scale = (Math.min(this.canvas.width, this.canvas.height) / this.config.size) * this.zoom;
    return {
      x: (sx - this.canvas.width * 0.5) / scale + this.panX,
      z: (sy - this.canvas.height * 0.5) / scale + this.panZ
    };
  }

  private findPoiAt(worldX: number, worldZ: number): PoiConfig | null {
    const scale = (Math.min(this.canvas.width, this.canvas.height) / this.config.size) * this.zoom;
    const hitRadius = 14 / Math.max(0.2, scale);
    for (const poi of this.config.pois) {
      if (!this.enabledDistricts.has(poi.district)) continue;
      if (Math.hypot(poi.position.x - worldX, poi.position.z - worldZ) <= hitRadius) {
        return poi;
      }
    }
    return null;
  }

  private populateSidebar(): void {
    const toggleBox = this.overlay.querySelector('#map-district-toggles') as HTMLElement;
    for (const d of this.config.districts) {
      const label = document.createElement('label');
      label.style.cssText = 'display:flex;align-items:center;gap:6px;cursor:pointer;';
      label.innerHTML = `<input type="checkbox" checked /> <span style="display:inline-block;width:10px;height:10px;background:${d.minimapColor};border-radius:2px;"></span> ${d.name}`;
      const cb = label.querySelector('input')!;
      cb.addEventListener('change', () => {
        if (cb.checked) this.enabledDistricts.add(d.id);
        else this.enabledDistricts.delete(d.id);
      });
      toggleBox.appendChild(label);
    }

    const legendBox = this.overlay.querySelector('#map-legend') as HTMLElement;
    for (const meta of Object.values(POI_META)) {
      const item = document.createElement('div');
      item.style.cssText = 'display:flex;align-items:center;gap:5px;';
      item.innerHTML = `<span style="display:inline-flex;align-items:center;justify-content:center;width:15px;height:15px;border-radius:50%;background:${meta.color};color:#120d09;font-weight:bold;font-size:9px;">${meta.icon}</span> ${meta.label}`;
      legendBox.appendChild(item);
    }
  }

  private bindCanvasEvents(): void {
    this.canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.12 : 0.89;
      this.zoom = Math.max(0.75, Math.min(4.0, this.zoom * factor));
    });

    this.canvas.addEventListener('mousedown', (e) => {
      if (e.button === 0) {
        this.dragging = true;
        this.dragMoved = false;
        this.lastMouseX = e.clientX;
        this.lastMouseY = e.clientY;
        this.canvas.style.cursor = 'grabbing';
      }
    });

    window.addEventListener('mouseup', () => {
      this.dragging = false;
      this.canvas.style.cursor = 'grab';
    });

    this.canvas.addEventListener('mousemove', (e) => {
      if (this.dragging) {
        const dx = e.clientX - this.lastMouseX;
        const dy = e.clientY - this.lastMouseY;
        if (Math.hypot(dx, dy) > 3) this.dragMoved = true;
        const scale = (Math.min(this.canvas.width, this.canvas.height) / this.config.size) * this.zoom;
        this.panX -= dx / scale;
        this.panZ -= dy / scale;
        this.lastMouseX = e.clientX;
        this.lastMouseY = e.clientY;
        return;
      }

      const w = this.screenToWorld(e.clientX, e.clientY);
      const poi = this.findPoiAt(w.x, w.z);
      this.hoveredPoi = poi;
      if (poi) {
        this.tooltipEl.style.display = 'block';
        this.tooltipEl.style.left = `${e.clientX + 12}px`;
        this.tooltipEl.style.top = `${e.clientY + 12}px`;
        this.tooltipEl.textContent = `${poi.name} (${POI_META[poi.type].label})`;
      } else {
        this.tooltipEl.style.display = 'none';
      }
    });

    this.canvas.addEventListener('click', (e) => {
      if (this.dragMoved) return;
      const w = this.screenToWorld(e.clientX, e.clientY);
      const poi = this.findPoiAt(w.x, w.z);
      if (poi) {
        this.selectedPoi = poi;
        this.bus.emit('POI_CLICK', { poi });
        const meta = POI_META[poi.type];
        const canFastTravel = meta.safeFastTravel && this.discoveredDistricts.has(poi.district);
        this.infoEl.innerHTML = `
          <div style="color:#e29b38;font-weight:bold;">${poi.name}</div>
          <div style="color:#bba98b;font-size:12px;margin:4px 0;">Type: ${meta.label} • District: ${poi.district}</div>
          <div style="display:flex;gap:6px;margin-top:8px;">
            <button class="btn btn-primary" id="btn-set-poi-wp">Set Waypoint</button>
            ${canFastTravel ? '<button class="btn" id="btn-fast-travel">Fast Travel</button>' : ''}
          </div>
        `;
        this.infoEl.querySelector('#btn-set-poi-wp')?.addEventListener('click', () => {
          this.bus.emit('WAYPOINT_SET', {
            position: { x: poi.position.x, z: poi.position.z },
            label: poi.name,
            path: []
          });
        });
        this.infoEl.querySelector('#btn-fast-travel')?.addEventListener('click', () => {
          this.onFastTravel(poi);
          this.setOpen(false);
        });
      } else {
        this.bus.emit('WAYPOINT_SET', {
          position: w,
          label: `Custom (${Math.round(w.x)}, ${Math.round(w.z)})`,
          path: []
        });
      }
    });

    this.canvas.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      const w = this.screenToWorld(e.clientX, e.clientY);
      const poi = this.findPoiAt(w.x, w.z);
      if (poi && POI_META[poi.type].safeFastTravel && this.discoveredDistricts.has(poi.district)) {
        this.onFastTravel(poi);
        this.setOpen(false);
      }
    });
  }
}
