# Core Systems Architecture (No-Engine Design)

| System | Responsibility |
| :--- | :--- |
| **Game Loop** | Fixed-timestep simulation update separated from variable-rate rendering. |
| **First-Person Controller** | Camera, pointer lock, stamina, AABB/capsule collision. |
| **Interaction System** | Camera raycast to pick up, use stations, open doors, and talk to NPCs. |
| **Inventory** | Fixed slots, item stacking, drag-and-drop, hidden vehicle compartments. |
| **Station System** | Generic `Station` class (`input`, `output`, `timer`, `recipe`, `worker`) reused across mash tub, fermenter, still, barrel, bottler. |
| **NPC System** | Daily schedules, A* pathfinding, state machines. |
| **Dialogue & Deal UI** | Offer, counteroffer, haggle meter, accept/refuse feedback. |
| **Police AI** | Vision cone, suspicion buildup, investigation, chase, trunk search, arrest. |
| **Employee AI** | Task queue and station-to-station item hauling. |
| **Economy** | Dynamic pricing, district demand, market saturation, employee wages, laundering. |
| **Save System** | Versioned JSON serialization. |
| **Mod Loader** | Loads recipes, items, and customers from `data/*.json`. |
| **Co-op Networking** | WebSocket server, host-authoritative state, input-based sync (2–4 players). |
| **Audio** | 3D positional sound effects and layered adaptive music. |
