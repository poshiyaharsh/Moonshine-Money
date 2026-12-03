import * as THREE from 'three';
import type { DayNightConfig, WeatherState } from './types';

/**
 * Manages the 24-hour Prohibition-era day/night lighting cycle and weather particle hooks.
 */
export class DayNightController {
  public readonly sunLight: THREE.DirectionalLight;
  public readonly hemiLight: THREE.HemisphereLight;
  public gameHour: number;

  private readonly sunColorDay: THREE.Color;
  private readonly sunColorGolden: THREE.Color;
  private readonly ambientDay: THREE.Color;
  private readonly ambientNight: THREE.Color;
  private readonly fogDay: THREE.Color;
  private readonly fogNight: THREE.Color;

  private weather: WeatherState = {
    rainEnabled: false,
    fogEnabled: true,
    fogDensity: 0.0042
  };

  private rainPoints: THREE.Points;
  private rainPositions: Float32Array;

  /**
   * Initializes directional sun, hemisphere ambient light, fog, and rain particle system.
   */
  constructor(
    private readonly scene: THREE.Scene,
    private readonly config: DayNightConfig,
    private readonly windowMaterial: THREE.MeshStandardMaterial,
    private readonly lampBulbMaterial: THREE.MeshStandardMaterial
  ) {
    this.gameHour = config.startHour;
    this.sunColorDay = new THREE.Color(config.daySunColor);
    this.sunColorGolden = new THREE.Color(config.goldenHourColor);
    this.ambientDay = new THREE.Color(config.dayAmbientColor);
    this.ambientNight = new THREE.Color(config.nightAmbientColor);
    this.fogDay = new THREE.Color(config.fogColorDay);
    this.fogNight = new THREE.Color(config.fogColorNight);

    this.hemiLight = new THREE.HemisphereLight(this.ambientDay, 0x26201b, 0.75);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(this.sunColorGolden, 1.3);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 360;
    const d = 140;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    // Simple rain particle hook
    const dropCount = 900;
    this.rainPositions = new Float32Array(dropCount * 3);
    for (let i = 0; i < dropCount; i++) {
      this.rainPositions[i * 3] = (Math.random() - 0.5) * 60;
      this.rainPositions[i * 3 + 1] = Math.random() * 24;
      this.rainPositions[i * 3 + 2] = (Math.random() - 0.5) * 60;
    }
    const rainGeo = new THREE.BufferGeometry();
    rainGeo.setAttribute('position', new THREE.BufferAttribute(this.rainPositions, 3));
    const rainMat = new THREE.PointsMaterial({
      color: 0x9bb7d4,
      size: 0.16,
      transparent: true,
      opacity: 0.65
    });
    this.rainPoints = new THREE.Points(rainGeo, rainMat);
    this.rainPoints.visible = false;
    this.scene.add(this.rainPoints);

    this.applyLighting();
  }

  /**
   * Advances the in-game clock and updates lighting, fog, and weather particles.
   */
  update(dt: number, playerX: number, playerZ: number): void {
    const hoursPerSecond = 1 / Math.max(1, this.config.realSecondsPerGameHour);
    this.gameHour = (this.gameHour + dt * hoursPerSecond) % 24;

    // Keep shadow frustum centered near player
    this.sunLight.target.position.set(playerX, 0, playerZ);
    this.applyLighting(playerX, playerZ);

    if (this.weather.rainEnabled) {
      this.rainPoints.position.set(playerX, 0, playerZ);
      for (let i = 0; i < this.rainPositions.length; i += 3) {
        this.rainPositions[i + 1] -= 24 * dt;
        if (this.rainPositions[i + 1] < 0) {
          this.rainPositions[i + 1] = 24;
        }
      }
      (this.rainPoints.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    }
  }

  /**
   * Sets the in-game hour directly (0..24) for testing or story events.
   */
  setTimeOfDay(hour: number): void {
    this.gameHour = ((hour % 24) + 24) % 24;
    this.applyLighting();
  }

  /**
   * Toggles rain particle effects on or off.
   */
  setRainEnabled(enabled: boolean): void {
    this.weather.rainEnabled = enabled;
    this.rainPoints.visible = enabled;
  }

  /**
   * Toggles atmospheric fog and optional fog density.
   */
  setFogEnabled(enabled: boolean, density = 0.0042): void {
    this.weather.fogEnabled = enabled;
    this.weather.fogDensity = density;
    this.applyLighting();
  }

  /**
   * Returns a snapshot of the current weather hook state.
   */
  getWeatherState(): WeatherState {
    return { ...this.weather };
  }

  /**
   * Formats the current in-game hour as HH:MM.
   */
  getFormattedTime(): string {
    const h = Math.floor(this.gameHour);
    const m = Math.floor((this.gameHour - h) * 60);
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }

  private applyLighting(centerX = 0, centerZ = 0): void {
    // Sun angle: 6:00 sunrise, 12:00 zenith, 18:00 sunset
    const sunAngle = ((this.gameHour - 6) / 24) * Math.PI * 2;
    const sunElevation = Math.sin(sunAngle);
    const dayFactor = THREE.MathUtils.clamp((sunElevation + 0.15) / 0.5, 0, 1);
    const goldenFactor = THREE.MathUtils.clamp(1 - Math.abs(sunElevation - 0.15) * 3.2, 0, 1);

    this.sunLight.position.set(
      centerX + Math.cos(sunAngle) * 140,
      Math.max(12, sunElevation * 160),
      centerZ - 60
    );
    this.sunLight.intensity = dayFactor * 1.45;
    this.sunLight.color.copy(this.sunColorDay).lerp(this.sunColorGolden, goldenFactor);

    this.hemiLight.color.copy(this.ambientNight).lerp(this.ambientDay, dayFactor);
    this.hemiLight.intensity = 0.35 + dayFactor * 0.55;

    const skyColor = this.fogNight.clone().lerp(this.fogDay, dayFactor);
    this.scene.background = skyColor;

    if (this.weather.fogEnabled) {
      const density = this.weather.rainEnabled
        ? Math.max(this.weather.fogDensity, 0.0085)
        : this.weather.fogDensity;
      this.scene.fog = new THREE.FogExp2(skyColor.getHex(), density);
    } else {
      this.scene.fog = null;
    }

    // Warm yellow windows & street lamps glow at dusk/night
    const nightFactor = 1 - dayFactor;
    this.windowMaterial.emissiveIntensity = 0.15 + nightFactor * 1.1;
    this.lampBulbMaterial.emissiveIntensity = 0.25 + nightFactor * 1.5;
  }
}
