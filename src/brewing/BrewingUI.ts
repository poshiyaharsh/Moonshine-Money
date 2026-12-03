import type { BrewingInventory } from './BrewingInventory';
import type { BrewingManager } from './BrewingManager';
import { computeBatchSalePrice } from './QualityModel';
import type { SaveSystem } from './SaveSystem';
import type { BrewingStation } from './Station';

/**
 * 1920s Ledger UI for brewing stations, hotbar inventory, supplier shop, save/load, and F3 debug tools.
 */
export class BrewingUI {
  private readonly hudBar: HTMLElement;
  private readonly hotbarEl: HTMLElement;
  private readonly backdrop: HTMLElement;
  private readonly modalEl: HTMLElement;
  private readonly f3Panel: HTMLElement;

  private activeStation: BrewingStation | null = null;
  private shopOpen = false;
  private f3Open = false;
  private money = 200;

  /**
   * Mounts the hotbar, cash/save bar, station modal, and F3 debug panel.
   */
  constructor(
    parent: HTMLElement,
    private readonly manager: BrewingManager,
    private readonly inventory: BrewingInventory,
    private readonly saveSystem: SaveSystem,
    private readonly getGameHour: () => number,
    private readonly setGameHour: (h: number) => void,
    private readonly onRequestPointerLock: () => void
  ) {
    this.hudBar = document.createElement('div');
    this.hudBar.style.cssText =
      'position:fixed;bottom:94px;left:50%;transform:translateX(-50%);display:flex;gap:8px;align-items:center;background:rgba(24,18,13,0.9);border:1px solid #b88b4a;padding:6px 12px;border-radius:4px;z-index:16;font-size:13px;';
    this.hudBar.innerHTML = `
      <span id="brew-cash" style="color:#9ed18b;font-weight:bold;">$200</span>
      <button class="btn" id="btn-open-shop">Supplier [B]</button>
      <button class="btn" id="btn-save-game">Save</button>
      <button class="btn" id="btn-load-game">Load</button>
    `;
    parent.appendChild(this.hudBar);

    this.hotbarEl = document.createElement('div');
    this.hotbarEl.className = 'inventory-bar';
    this.hotbarEl.style.zIndex = '16';
    parent.appendChild(this.hotbarEl);

    this.backdrop = document.createElement('div');
    this.backdrop.className = 'modal-backdrop';
    this.backdrop.innerHTML = `<div class="station-modal" style="width:540px;max-height:88vh;overflow-y:auto;" id="brew-modal-body"></div>`;
    parent.appendChild(this.backdrop);
    this.modalEl = this.backdrop.querySelector('#brew-modal-body') as HTMLElement;

    this.f3Panel = document.createElement('div');
    this.f3Panel.style.cssText =
      'position:fixed;top:14px;left:50%;transform:translateX(-50%);background:rgba(18,14,10,0.95);border:2px solid #e29b38;padding:12px 16px;border-radius:6px;z-index:35;display:none;min-width:420px;font-size:12px;';
    parent.appendChild(this.f3Panel);

    this.hudBar.querySelector('#btn-open-shop')?.addEventListener('click', () => {
      document.exitPointerLock();
      this.openShop();
    });
    this.hudBar.querySelector('#btn-save-game')?.addEventListener('click', () => {
      this.saveSystem.save(this.manager, this.inventory, this.money, this.getGameHour());
      this.renderHotbar();
    });
    this.hudBar.querySelector('#btn-load-game')?.addEventListener('click', () => {
      const loaded = this.saveSystem.load(this.manager, this.inventory);
      if (loaded) {
        this.money = loaded.money;
        this.setGameHour(loaded.gameHour);
        this.renderHotbar();
        if (this.activeStation) this.renderStationModal();
      }
    });

    this.renderHotbar();
  }

  /** Returns current player money. */
  getMoney(): number {
    return this.money;
  }

  /** Sets player money and updates HUD. */
  setMoney(amount: number): void {
    this.money = Math.max(0, Math.round(amount));
    const el = this.hudBar.querySelector('#brew-cash');
    if (el) el.textContent = `$${this.money}`;
  }

  /** Returns true when a brewing modal or shop is open. */
  isModalOpen(): boolean {
    return this.activeStation !== null || this.shopOpen;
  }

  /** Opens the station modal for the given station id. */
  openStation(stationId: string): boolean {
    const st = this.manager.getStation(stationId);
    if (!st) return false;
    this.shopOpen = false;
    this.activeStation = st;
    document.exitPointerLock();
    this.backdrop.classList.add('open');
    this.renderStationModal();
    return true;
  }

  /** Opens the supplier shop modal. */
  openShop(): void {
    this.activeStation = null;
    this.shopOpen = true;
    document.exitPointerLock();
    this.backdrop.classList.add('open');
    this.renderShopModal();
  }

  /** Closes any open station or shop modal. */
  closeModal(): void {
    this.activeStation = null;
    this.shopOpen = false;
    this.backdrop.classList.remove('open');
    this.onRequestPointerLock();
  }

  /** Toggles the F3 Brewing Debug panel. */
  toggleF3Debug(): void {
    this.f3Open = !this.f3Open;
    this.f3Panel.style.display = this.f3Open ? 'block' : 'none';
    if (this.f3Open) {
      document.exitPointerLock();
      this.renderF3Panel();
    }
  }

  /** Refreshes live progress in an open station modal. */
  refresh(): void {
    if (this.activeStation) this.renderStationModal();
    if (this.f3Open) this.renderF3Panel();
  }

  /** Renders the 8-slot hotbar at the bottom of the screen. */
  renderHotbar(): void {
    this.setMoney(this.money);
    this.hotbarEl.innerHTML = '';
    for (let i = 0; i < 8; i++) {
      const slot = this.inventory.getSlot(i);
      const div = document.createElement('div');
      div.className = 'inv-slot';
      div.draggable = Boolean(slot);
      div.dataset.invIndex = String(i);

      if (!slot) {
        div.innerHTML = `<span style="opacity:0.25">${i + 1}</span>`;
      } else {
        const def = this.manager.recipes.getItem(slot.itemId);
        const label = slot.batch?.brandName ? `★ ${slot.batch.brandName}` : `Q:${slot.quality}`;
        div.innerHTML = `
          <div style="font-weight:bold;line-height:1.15">${def?.name ?? slot.itemId}</div>
          <div class="stats">${label}</div>
          <div class="qty">x${slot.qty}</div>
        `;
      }
      this.hotbarEl.appendChild(div);
    }
  }

  private renderStationModal(): void {
    const st = this.activeStation;
    if (!st) return;

    const recipes = this.manager.recipes.getRecipesForStation(st.def.id);
    const pct = Math.round(st.getProgress() * 100);
    const rem = st.getRemainingMinutes();
    const stateColor =
      st.state === 'Done' ? '#6ea864' : st.state === 'Running' ? '#e29b38' : st.state === 'Failed' || st.state === 'Blocked' ? '#d9534f' : '#bba98b';

    const inputHtml = st.inputSlots
      .map((slot, idx) => {
        const name = slot ? (this.manager.recipes.getItem(slot.itemId)?.name ?? slot.itemId) : 'Empty Input';
        return `<button class="btn" data-st-in="${idx}" style="min-width:110px;text-align:left;font-size:11px;">
          <div>${name}</div>
          <div style="color:#bba98b">${slot ? `x${slot.qty} (Q:${slot.quality})` : 'Click/Drop'}</div>
        </button>`;
      })
      .join('');

    const outputHtml = st.outputSlots
      .map((slot) => {
        if (!slot) return `<div class="inv-slot" style="opacity:0.35">Empty Out</div>`;
        const name = this.manager.recipes.getItem(slot.itemId)?.name ?? slot.itemId;
        const b = slot.batch;
        return `<div class="inv-slot" style="width:150px;">
          <div><strong>${b?.variantName ?? name}</strong></div>
          <div class="stats">Q:${slot.quality} ABV:${b?.strength ?? 0}% ${b?.badBatch ? '⚠ BAD' : ''}</div>
          <div class="qty">x${slot.qty}</div>
        </div>`;
      })
      .join('');

    // Mini-interactions per station type
    let miniHtml = '';
    if (st.def.id === 'mash_tub') {
      miniHtml = `<div class="row-actions"><button class="btn" id="btn-stir-mash">Stir Mash (Bonus: ${st.stirBonus}%)</button></div>`;
    } else if (st.def.id === 'pot_still') {
      const ideal = st.currentRecipe?.tuning.idealTemp ?? 82;
      miniHtml = `<div style="margin-top:8px;font-size:12px;">
        Still Temp: <strong>${st.tempSetting}°C</strong> (Ideal: ${ideal}°C)
        <input type="range" id="still-temp-slider" min="50" max="115" value="${st.tempSetting}" style="width:100%;" />
      </div>`;
    } else if (st.def.id === 'bottling_table') {
      miniHtml = `<div class="row-actions"><button class="btn" id="btn-pump-bottler">Steady Funnel (Bonus: ${st.bottlingBonus}%)</button></div>`;
    } else if (st.def.id === 'labeling_table') {
      const brands = this.manager.recipes.getAllBrands();
      miniHtml = `<div class="section-label">Brand Label</div>
        <select id="brand-select" class="btn" style="width:100%;">
          ${brands.map((b) => `<option value="${b.id}" ${st.selectedBrandId === b.id ? 'selected' : ''}>${b.name} (${b.priceTier}x)</option>`).join('')}
        </select>`;
    }

    this.modalEl.innerHTML = `
      <div class="modal-header">
        <div>
          <h2>${st.def.name}</h2>
          <div style="font-size:11px;color:${stateColor};font-weight:bold;">State: ${st.state}${st.errorReason ? ` — ${st.errorReason}` : ''}</div>
        </div>
        <button class="btn" id="close-brew-modal">Close [Esc]</button>
      </div>

      <div class="section-label">Recipes</div>
      <div class="recipe-list">
        ${recipes
          .map((r) => {
            const reqs = r.inputs.map((i) => `${this.manager.recipes.getItem(i.itemId)?.name ?? i.itemId} x${i.amount}`).join(' + ');
            const active = st.currentRecipe?.id === r.id ? 'active' : '';
            return `<button class="btn recipe-btn ${active}" data-rec-id="${r.id}">
              <span>${r.name}</span>
              <span style="font-size:11px;color:#bba98b">${reqs} (${r.durationMinutes}m)</span>
            </button>`;
          })
          .join('')}
      </div>

      <div class="section-label">Input Slots (Click inventory slot below to load)</div>
      <div class="row-actions">${inputHtml}</div>
      <div class="row-actions">
        ${this.inventory
          .getSlots()
          .map((s, idx) =>
            s
              ? `<button class="btn" data-inv-load="${idx}" style="font-size:11px;padding:4px 7px;">+${this.manager.recipes.getItem(s.itemId)?.name ?? s.itemId} (${s.qty})</button>`
              : ''
          )
          .join('')}
      </div>

      ${miniHtml}

      <div class="section-label">Progress: ${pct}% (${rem} in-game min left)</div>
      <div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div>

      <div class="section-label">Output Slots</div>
      <div class="row-actions">${outputHtml}</div>

      <div class="row-actions" style="margin-top:14px;">
        <button class="btn btn-primary" id="btn-start-brew" ${st.state === 'Running' ? 'disabled' : ''}>Start Brew</button>
        <button class="btn" id="btn-collect-brew" ${st.outputSlots.every((o) => o === null) ? 'disabled' : ''}>Collect Output</button>
        ${st.state === 'Failed' || st.state === 'Blocked' ? '<button class="btn" id="btn-reset-fault">Clear Fault</button>' : ''}
      </div>
    `;

    this.modalEl.querySelector('#close-brew-modal')?.addEventListener('click', () => this.closeModal());
    this.modalEl.querySelectorAll('[data-rec-id]').forEach((b) => {
      b.addEventListener('click', () => {
        st.setRecipe((b as HTMLElement).dataset.recId!);
        this.renderStationModal();
      });
    });

    this.modalEl.querySelectorAll('[data-inv-load]').forEach((b) => {
      b.addEventListener('click', () => {
        const idx = Number((b as HTMLElement).dataset.invLoad);
        const taken = this.inventory.takeFromSlot(idx, 1);
        if (taken) {
          if (!st.insertInput(taken)) {
            this.inventory.addItem(taken);
          }
          this.renderHotbar();
          this.renderStationModal();
        }
      });
    });

    this.modalEl.querySelectorAll('[data-st-in]').forEach((b) => {
      b.addEventListener('click', () => {
        const idx = Number((b as HTMLElement).dataset.stIn);
        const removed = st.takeInput(idx);
        if (removed) {
          this.inventory.addItem(removed);
          this.renderHotbar();
          this.renderStationModal();
        }
      });
    });

    this.modalEl.querySelector('#btn-stir-mash')?.addEventListener('click', () => {
      st.stirBonus = Math.min(100, st.stirBonus + 8);
      this.renderStationModal();
    });
    this.modalEl.querySelector('#still-temp-slider')?.addEventListener('input', (e) => {
      st.tempSetting = Number((e.target as HTMLInputElement).value);
    });
    this.modalEl.querySelector('#btn-pump-bottler')?.addEventListener('click', () => {
      st.bottlingBonus = Math.min(100, st.bottlingBonus + 8);
      this.renderStationModal();
    });
    this.modalEl.querySelector('#brand-select')?.addEventListener('change', (e) => {
      st.selectedBrandId = (e.target as HTMLSelectElement).value;
    });

    this.modalEl.querySelector('#btn-start-brew')?.addEventListener('click', () => {
      st.start();
      this.renderStationModal();
    });
    this.modalEl.querySelector('#btn-collect-brew')?.addEventListener('click', () => {
      const outs = st.collectAllOutput();
      for (const o of outs) this.inventory.addItem(o);
      this.renderHotbar();
      this.renderStationModal();
    });
    this.modalEl.querySelector('#btn-reset-fault')?.addEventListener('click', () => {
      st.resetFault();
      this.renderStationModal();
    });
  }

  private renderShopModal(): void {
    const buyables = this.manager.recipes
      .getAllItems()
      .filter((i) => i.type === 'ingredient' || i.type === 'tool');

    this.modalEl.innerHTML = `
      <div class="modal-header">
        <h2>Harlow Bay Supplier &amp; Fence ($${this.money})</h2>
        <button class="btn" id="close-shop-btn">Close [Esc]</button>
      </div>
      <div class="row-actions" style="margin-bottom:10px;">
        <button class="btn btn-primary" id="btn-sell-all-bottles">Sell Bottled Spirits in Inventory</button>
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
        ${buyables
          .map(
            (it) => `<button class="btn" data-buy-id="${it.id}" style="text-align:left;font-size:12px;">
              <div><strong>${it.name}</strong> — $${it.basePrice}</div>
              <div style="color:#bba98b;font-size:10px;">${it.description}</div>
            </button>`
          )
          .join('')}
      </div>
    `;

    this.modalEl.querySelector('#close-shop-btn')?.addEventListener('click', () => this.closeModal());
    this.modalEl.querySelectorAll('[data-buy-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = (btn as HTMLElement).dataset.buyId!;
        const item = this.manager.recipes.getItem(id);
        if (item && this.money >= item.basePrice) {
          this.setMoney(this.money - item.basePrice);
          this.inventory.addItem({ itemId: item.id, qty: 1, quality: 75 });
          this.renderHotbar();
          this.renderShopModal();
        }
      });
    });

    this.modalEl.querySelector('#btn-sell-all-bottles')?.addEventListener('click', () => {
      let earned = 0;
      for (let i = 0; i < this.inventory.maxSlots; i++) {
        const slot = this.inventory.getSlot(i);
        if (!slot) continue;
        const def = this.manager.recipes.getItem(slot.itemId);
        if (def && def.type === 'product') {
          const brand = slot.batch?.brandId ? this.manager.recipes.getBrand(slot.batch.brandId) : undefined;
          const unitPrice = computeBatchSalePrice(def.basePrice, slot.batch, brand?.priceTier ?? 1.0);
          earned += unitPrice * slot.qty;
          this.inventory.takeFromSlot(i, slot.qty);
        }
      }
      if (earned > 0) {
        this.setMoney(this.money + earned);
        this.renderHotbar();
        this.renderShopModal();
      }
    });
  }

  private renderF3Panel(): void {
    const running = this.manager.getRunningStations();
    const done = this.manager.getDoneStations();
    const latestBatch = done[0]?.outputSlots.find((s) => s?.batch)?.batch;

    this.f3Panel.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
        <strong style="color:#e29b38;">F3 Brewing Debug Tools</strong>
        <button class="btn" id="close-f3-btn">Close</button>
      </div>
      <div class="row-actions">
        <button class="btn" id="dbg-give-starter">+Starter Pack</button>
        <button class="btn" id="dbg-add-cash">+$500</button>
        <button class="btn" id="dbg-adv-prog">+50% Progress</button>
        <button class="btn btn-primary" id="dbg-finish-all">Finish Instantly</button>
        <button class="btn" id="dbg-force-bad">Force Bad Batch</button>
      </div>
      <div style="margin-top:8px;color:#bba98b;">
        Running: ${running.length} | Done: ${done.length} | Blocked/Failed: ${this.manager.getBlockedStations().length}
      </div>
      ${
        latestBatch
          ? `<div style="margin-top:6px;background:#120d09;padding:6px;border-radius:4px;">
              <strong>Latest Batch:</strong> ${latestBatch.type} | Quality: ${latestBatch.qualityScore} | Purity: ${latestBatch.purity} | ABV: ${latestBatch.strength}% | Bad: ${latestBatch.badBatch}
            </div>`
          : ''
      }
    `;

    this.f3Panel.querySelector('#close-f3-btn')?.addEventListener('click', () => this.toggleF3Debug());
    this.f3Panel.querySelector('#dbg-give-starter')?.addEventListener('click', () => {
      for (const id of ['corn', 'sugar', 'water', 'yeast', 'empty_bottle', 'cork', 'label_paper', 'honey']) {
        this.inventory.addItem({ itemId: id, qty: 4, quality: 80 });
      }
      this.renderHotbar();
    });
    this.f3Panel.querySelector('#dbg-add-cash')?.addEventListener('click', () => this.setMoney(this.money + 500));
    this.f3Panel.querySelector('#dbg-adv-prog')?.addEventListener('click', () => {
      for (const st of this.manager.getRunningStations()) {
        if (st.currentRecipe) st.update(st.currentRecipe.durationMinutes * 0.5, 0.99);
      }
      this.refresh();
    });
    this.f3Panel.querySelector('#dbg-finish-all')?.addEventListener('click', () => {
      for (const st of this.manager.getRunningStations()) {
        st.completeBatch(0.99, false);
      }
      this.refresh();
    });
    this.f3Panel.querySelector('#dbg-force-bad')?.addEventListener('click', () => {
      for (const st of this.manager.getRunningStations()) {
        st.completeBatch(0.01, true);
      }
      this.refresh();
    });
  }
}
