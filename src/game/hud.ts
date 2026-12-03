import type { GameDataRegistry } from '../core/dataLoader';
import type { Inventory } from '../core/inventory';
import type { Station } from '../core/station';
import type { Employee } from '../core/types';

export interface HudController {
  setCash: (cash: number) => void;
  setPrompt: (text: string | null) => void;
  renderInventory: (inventory: Inventory) => void;
  openStationModal: (station: Station) => void;
  refreshStationModal: () => void;
  closeStationModal: () => void;
  isModalOpen: () => boolean;
}

const OLD_PETE: Employee = {
  id: 'emp_pete',
  name: 'Old Pete',
  role: 'brewer',
  speed: 2.0,
  skill: 2,
  loyalty: 0.9,
  wage: 15
};

export function createHud(
  root: HTMLElement,
  registry: GameDataRegistry,
  inventory: Inventory,
  onEnterCellar: () => void,
  onExitModal: () => void
): HudController {
  root.innerHTML = `
    <div class="film-overlay"></div>
    <div class="crosshair"></div>

    <div class="top-bar">
      <div class="ledger-card title-badge">
        <h1>Moonshine &amp; Money</h1>
        <p>1920 Prohibition Cellar • WASD Move • Mouse Look • [E] Interact</p>
      </div>
      <div class="ledger-card">
        <div class="cash-display" id="cash-display">$150</div>
      </div>
    </div>

    <div class="prompt-banner" id="prompt-banner"></div>
    <div class="inventory-bar" id="inventory-bar"></div>

    <div class="modal-backdrop" id="station-modal-backdrop">
      <div class="station-modal" id="station-modal"></div>
    </div>

    <div class="start-overlay" id="start-overlay">
      <div class="start-box">
        <h2>Cellar #1 — Docks District</h2>
        <p>
          Welcome to your first Prohibition cellar. Grab grain, sugar, honey, and bottles
          from the <strong>Supply Crate</strong>, brew through the <strong>Mash Tub → Fermenter →
          Pot Still → Barrel Rack → Bottling Table</strong>, and sell finished bottles at the
          <strong>Speakeasy Drop Box</strong>.
        </p>
        <button class="btn btn-primary" id="enter-cellar-btn">Enter Cellar</button>
      </div>
    </div>
  `;

  const cashEl = root.querySelector('#cash-display') as HTMLElement;
  const promptEl = root.querySelector('#prompt-banner') as HTMLElement;
  const invEl = root.querySelector('#inventory-bar') as HTMLElement;
  const backdropEl = root.querySelector('#station-modal-backdrop') as HTMLElement;
  const modalEl = root.querySelector('#station-modal') as HTMLElement;
  const startOverlay = root.querySelector('#start-overlay') as HTMLElement;
  const enterBtn = root.querySelector('#enter-cellar-btn') as HTMLButtonElement;

  let activeStation: Station | null = null;

  enterBtn.addEventListener('click', () => {
    startOverlay.classList.add('hidden');
    onEnterCellar();
  });

  const closeStationModal = () => {
    activeStation = null;
    backdropEl.classList.remove('open');
    onExitModal();
  };

  const renderInventory = (inv: Inventory) => {
    invEl.innerHTML = '';
    for (const slot of inv.getSlots()) {
      const div = document.createElement('div');
      div.className = 'inv-slot';
      if (!slot) {
        div.innerHTML = `<span style="opacity:0.3">Empty</span>`;
      } else {
        const def = registry.getItem(slot.itemId);
        const statText = slot.stats
          ? `Q:${slot.stats.quality} P:${slot.stats.purity}`
          : '';
        div.innerHTML = `
          <div>${def?.name ?? slot.itemId}</div>
          <div class="stats">${statText}</div>
          <div class="qty">x${slot.qty}</div>
        `;
      }
      invEl.appendChild(div);
    }
  };

  const renderStationModal = () => {
    if (!activeStation) return;
    const station = activeStation;
    const recipes = registry.getRecipesForStation(station.type);
    const pct = Math.round(station.getProgress() * 100);
    const canLoad =
      station.recipe?.inputs.every((req) => inventory.countItem(req.itemId) >= req.qty) ??
      false;

    const inputSummary =
      station.input.length > 0
        ? station.input
            .map((s) => `${registry.getItem(s.itemId)?.name ?? s.itemId} x${s.qty}`)
            .join(', ')
        : 'None';

    const outputSummary =
      station.output.length > 0
        ? station.output
            .map((s) => {
              const name = registry.getItem(s.itemId)?.name ?? s.itemId;
              const stats = s.stats ? ` (Q:${s.stats.quality} P:${s.stats.purity})` : '';
              return `${name} x${s.qty}${stats}`;
            })
            .join(', ')
        : 'None';

    modalEl.innerHTML = `
      <div class="modal-header">
        <h2>${station.name}</h2>
        <button class="btn" id="close-modal-btn">Close [Esc]</button>
      </div>

      <div class="section-label">Recipes</div>
      <div class="recipe-list">
        ${recipes
          .map((r) => {
            const reqText = r.inputs
              .map((i) => `${registry.getItem(i.itemId)?.name ?? i.itemId} x${i.qty}`)
              .join(' + ');
            const outName = registry.getItem(r.output.itemId)?.name ?? r.output.itemId;
            const active = station.recipe?.id === r.id ? 'active' : '';
            return `
              <button class="btn recipe-btn ${active}" data-recipe-id="${r.id}">
                <span>${outName}</span>
                <span style="font-size:11px;color:var(--text-muted)">${reqText} (${r.durationSeconds}s)</span>
              </button>
            `;
          })
          .join('')}
      </div>

      <div class="section-label">Progress (${pct}%)</div>
      <div class="progress-track">
        <div class="progress-fill" style="width:${pct}%"></div>
      </div>

      <div style="font-size:13px;line-height:1.5">
        <div><strong>Loaded Inputs:</strong> ${inputSummary}</div>
        <div><strong>Ready Output:</strong> ${outputSummary}</div>
        <div><strong>Worker:</strong> ${station.worker ? `${station.worker.name} (2x speed)` : 'Unassigned'}</div>
      </div>

      <div class="row-actions">
        <button class="btn btn-primary" id="load-inputs-btn" ${!canLoad ? 'disabled' : ''}>
          Load Inputs
        </button>
        <button class="btn" id="collect-output-btn" ${station.output.length === 0 ? 'disabled' : ''}>
          Collect Output
        </button>
        <button class="btn" id="toggle-worker-btn">
          ${station.worker ? 'Dismiss Old Pete' : 'Assign Old Pete'}
        </button>
      </div>
    `;

    modalEl.querySelector('#close-modal-btn')?.addEventListener('click', closeStationModal);

    modalEl.querySelectorAll('[data-recipe-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = (btn as HTMLElement).dataset.recipeId!;
        const recipe = registry.getRecipe(id);
        if (recipe) {
          station.assignRecipe(recipe);
          renderStationModal();
        }
      });
    });

    modalEl.querySelector('#load-inputs-btn')?.addEventListener('click', () => {
      if (!station.recipe) return;
      for (const req of station.recipe.inputs) {
        const removed = inventory.removeItem(req.itemId, req.qty);
        for (const stack of removed) {
          station.insertItem(stack);
        }
      }
      renderInventory(inventory);
      renderStationModal();
    });

    modalEl.querySelector('#collect-output-btn')?.addEventListener('click', () => {
      const outputs = station.collectAllOutput();
      for (const stack of outputs) {
        inventory.addItem(stack.itemId, stack.qty, stack.stats);
      }
      renderInventory(inventory);
      renderStationModal();
    });

    modalEl.querySelector('#toggle-worker-btn')?.addEventListener('click', () => {
      station.worker = station.worker ? undefined : OLD_PETE;
      renderStationModal();
    });
  };

  return {
    setCash: (cash) => {
      cashEl.textContent = `$${cash}`;
    },
    setPrompt: (text) => {
      if (!text) {
        promptEl.classList.remove('visible');
        promptEl.textContent = '';
      } else {
        promptEl.textContent = text;
        promptEl.classList.add('visible');
      }
    },
    renderInventory,
    openStationModal: (station) => {
      activeStation = station;
      if (!station.recipe) {
        const first = registry.getRecipesForStation(station.type)[0];
        if (first) station.assignRecipe(first);
      }
      backdropEl.classList.add('open');
      renderStationModal();
    },
    refreshStationModal: () => {
      if (activeStation) renderStationModal();
    },
    closeStationModal,
    isModalOpen: () => activeStation !== null
  };
}
