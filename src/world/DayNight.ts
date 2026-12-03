import * as THREE from 'three';
import type { DayNightConfig, Vec2, WeatherState } from './types';

interface TimePreset {
  hour: number;
  skyTop: THREE.Color;
  skyHorizon: THREE.Color;
  sunColor: THREE.Color;
  ambientSky: THREE.Color;
  fogColor: THREE.Color;
  sunIntensity: number;
  ambientIntensity: number;
  fogDensity: number;
}

const PRESETS: TimePreset[] = [
  {
    hour: 0,
    skyTop: new THREE.Color('#070c18'),
    skyHorizon: new THREE.Color('#132038'),
    sunColor: new THREE.Color('#5a7bb8'),
    ambientSky: new THREE.Color('#1d2d4a'),
    fogColor: new THREE.Color('#0d1524'),
    sunIntensity: 0.22,
    ambientIntensity: 0.42,
    fogDensity: 0.0052
  },
  {
    hour: 6, // Dawn (cold pink-orange)
    skyTop: new THREE.Color('#3b4269'),
    skyHorizon: new THREE.Color('#e08a6d'),
    sunColor: new THREE.Color('#ff9d76'),
    ambientSky: new THREE.Color('#8e707a'),
    fogColor: new THREE.Color('#b08379'),
    sunIntensity: 0.85,
    ambientIntensity: 0.65,
    fogDensity: 0.005
  },
  {
    hour: 12, // Day (warm clear)
    skyTop: new THREE.Color('#5885b8'),
    skyHorizon: new THREE.Color('#cbbba2'),
    sunColor: new THREE.Color('#fff0d1'),
    ambientSky: new THREE.Color('#9fa8b0'),
    fogColor: new THREE.Color('#bfb39f'),
    sunIntensity: 1.5,
    ambientIntensity: 0.9,
    fogDensity: 0.0032
  },
  {
    hour: 17.5, // Golden hour (deep amber, long shadows)
    skyTop: new THREE.Color('#3d4c73'),
    skyHorizon: new THREE.Color('#e8994a'),
    sunColor: new THREE.Color('#ff9e44'),
    ambientSky: new THREE.Color('#8c6d54'),
    fogColor: new THREE.Color('#c28c5c'),
    sunIntensity: 1.35,
    ambientIntensity: 0.72,
    fogDensity: 0.0044
  },
  {
    hour: 19.5, // Dusk
    skyTop: new THREE.Color('#1a223d'),
    skyHorizon: new THREE.Color('#7a4b5c'),
    sunColor: new THREE.Color('#d9725b'),
    ambientSky: new THREE.Color('#3c415e'),
    fogColor: new THREE.Color('#2c283b'),
    sunIntensity: 0.45,
    ambientIntensity: 0.48,
    fogDensity: 0.0055
  }
];

/**
 * Manages the 24-hour Prohibition-era day/night cycle, gradient sky dome, stars, clouds,
 * pooled nearest 14 street-lamp PointLights, lamp light cones, and wet-road rain hooks.
 */
export class DayNightController {
  public readonly sunLight: THREE.DirectionalLight;
  public readonly hemiLight: THREE.HemisphereLight;
  public gameHour: number;

  private readonly skyUniforms = {
    uTopColor: { value: new THREE.Color('#3d4c73') },
    uHorizonColor: { value: new THREE.Color('#e8994a') },
    uSunDir: { value: new THREE.Vector3(0, 0.5, -1) }
  };
  private readonly skyDome: THREE.Mesh;
  private readonly stars: THREE.Points;
  private readonly clouds: THREE.Mesh;
  private readonly cloudTex: THREE.Texture | null = null;

  private readonly lampPool: THREE.PointLight[] = [];
  private lampCones: THREE.InstancedMesh | null = null;
  private lampConeMat: THREE.MeshBasicMaterial;

  private weather: WeatherState = {
    rainEnabled: false,
    fogEnabled: true,
    fogDensity: 0.0042
  };

  private rainPoints: THREE.Points;
  private rainPositions: Float32Array;
  private lampPositions: readonly Vec2[] = [];
  private pavedRoadMaterial: THREE.MeshStandardMaterial | null = null;

  /**
   * Initializes sky dome, stars, clouds, sun, pooled street lights, and rain particles.
   */
  constructor(
    private readonly scene: THREE.Scene,
    private readonly config: DayNightConfig,
    private readonly windowMaterial: THREE.MeshStandardMaterial,
    private readonly lampBulbMaterial: THREE.MeshStandardMaterial
  ) {
    this.gameHour = config.startHour;

    // 1. Gradient Sky Dome + Sun Disc
    const skyGeo = new THREE.SphereGeometry(1200, 24, 16);
    const skyMat = new THREE.ShaderMaterial({
      uniforms: this.skyUniforms,
      side: THREE.BackSide,
      depthWrite: false,
      vertexShader: `
        varying vec3 vWorldDir;
        void main() {
          vWorldDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 uTopColor;
        uniform vec3 uHorizonColor;
        uniform vec3 uSunDir;
        varying vec3 vWorldDir;
        void main() {
          float h = clamp(vWorldDir.y, 0.0, 1.0);
          vec3 col = mix(uHorizonColor, uTopColor, pow(h, 0.55));
          float sunDot = max(dot(normalize(vWorldDir), normalize(uSunDir)), 0.0);
          col += vec3(1.0, 0.86, 0.62) * smoothstep(0.996, 0.9994, sunDot) * 1.4;
          col += vec3(1.0, 0.68, 0.35) * pow(sunDot, 28.0) * 0.35;
          gl_FragColor = vec4(col, 1.0);
        }
      `
    });
    this.skyDome = new THREE.Mesh(skyGeo, skyMat);
    this.scene.add(this.skyDome);

    // 2. Night Stars
    const starCount = 450;
    const starPos = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.random() * Math.PI * 0.45;
      const r = 1100;
      starPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      starPos[i * 3 + 1] = r * Math.cos(phi);
      starPos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    this.stars = new THREE.Points(
      starGeo,
      new THREE.PointsMaterial({ color: 0xe6efff, size: 1.4, transparent: true, opacity: 0.0 })
    );
    this.scene.add(this.stars);

    // 3. Scrolling Cloud Layer
    if (typeof document !== 'undefined') {
      const c = document.createElement('canvas');
      c.width = 128;
      c.height = 128;
      const ctx = c.getContext('2d')!;
      ctx.clearRect(0, 0, 128, 128);
      ctx.fillStyle = 'rgba(255,245,230,0.32)';
      for (let i = 0; i < 18; i++) {
        ctx.beginPath();
        ctx.arc(Math.random() * 128, Math.random() * 128, 12 + Math.random() * 18, 0, Math.PI * 2);
        ctx.fill();
      }
      this.cloudTex = new THREE.CanvasTexture(c);
      this.cloudTex.wrapS = THREE.RepeatWrapping;
      this.cloudTex.wrapT = THREE.RepeatWrapping;
      this.cloudTex.repeat.set(4, 4);
    }
    this.clouds = new THREE.Mesh(
      new THREE.PlaneGeometry(720, 720),
      new THREE.MeshBasicMaterial({
        map: this.cloudTex,
        transparent: true,
        opacity: 0.45,
        depthWrite: false,
        side: THREE.DoubleSide
      })
    );
    this.clouds.rotation.x = Math.PI / 2;
    this.clouds.position.y = 140;
    this.scene.add(this.clouds);

    // 4. Sun & Hemisphere Lights
    this.hemiLight = new THREE.HemisphereLight(0x8c6d54, 0x26201b, 0.72);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xff9e44, 1.35);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 320;
    const d = 110;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    // 5. Pooled 14 real PointLights for nearest street lamps
    for (let i = 0; i < 14; i++) {
      const pl = new THREE.PointLight(config.lampWarmColor, 0, 22, 1.6);
      pl.position.set(0, -50, 0);
      this.scene.add(pl);
      this.lampPool.push(pl);
    }

    this.lampConeMat = new THREE.MeshBasicMaterial({
      color: config.lampWarmColor,
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
      side: THREE.DoubleSide
    });

    // 6. Rain particles
    const dropCount = 900;
    this.rainPositions = new Float32Array(dropCount * 3);
    for (let i = 0; i < dropCount; i++) {
      this.rainPositions[i * 3] = (Math.random() - 0.5) * 60;
      this.rainPositions[i * 3 + 1] = Math.random() * 24;
      this.rainPositions[i * 3 + 2] = (Math.random() - 0.5) * 60;
    }
    const rainGeo = new THREE.BufferGeometry();
    rainGeo.setAttribute('position', new THREE.BufferAttribute(this.rainPositions, 3));
    this.rainPoints = new THREE.Points(
      rainGeo,
      new THREE.PointsMaterial({ color: 0x9bb7d4, size: 0.16, transparent: true, opacity: 0.65 })
    );
    this.rainPoints.visible = false;
    this.scene.add(this.rainPoints);

    this.applyLighting(0, 0);
  }

  /**
   * Registers street lamp coordinates and road material for pooled night lights & wet-road rain.
   */
  attachWorldLights(
    lampPositions: readonly Vec2[],
    pavedRoadMaterial: THREE.MeshStandardMaterial
  ): void {
    this.lampPositions = lampPositions;
    this.pavedRoadMaterial = pavedRoadMaterial;

    if (lampPositions.length > 0 && !this.lampCones) {
      const coneGeo = new THREE.ConeGeometry(2.4, 4.4, 10, 1, true);
      this.lampCones = new THREE.InstancedMesh(coneGeo, this.lampConeMat, lampPositions.length);
      const dummy = new THREE.Object3D();
      for (let i = 0; i < lampPositions.length; i++) {
        dummy.position.set(lampPositions[i].x, 2.25, lampPositions[i].z);
        dummy.updateMatrix();
        this.lampCones.setMatrixAt(i, dummy.matrix);
      }
      this.lampCones.instanceMatrix.needsUpdate = true;
      this.lampCones.computeBoundingSphere();
      this.lampCones.frustumCulled = false;
      this.scene.add(this.lampCones);
    }
  }

  /**
   * Advances time of day, sky clouds, pooled street lights, and rain particles.
   */
  update(dt: number, playerX: number, playerZ: number): void {
    const hoursPerSecond = 1 / Math.max(1, this.config.realSecondsPerGameHour);
    this.gameHour = (this.gameHour + dt * hoursPerSecond) % 24;

    this.skyDome.position.set(playerX, 0, playerZ);
    this.stars.position.set(playerX, 0, playerZ);
    this.clouds.position.set(playerX, 140, playerZ);
    if (this.cloudTex) {
      this.cloudTex.offset.x += dt * 0.006;
      this.cloudTex.offset.y += dt * 0.002;
    }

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
   * Sets the in-game hour directly (0..24).
   */
  setTimeOfDay(hour: number): void {
    this.gameHour = ((hour % 24) + 24) % 24;
    this.applyLighting(this.sunLight.target.position.x, this.sunLight.target.position.z);
  }

  /**
   * Toggles rain particles and wet-road specular reflections.
   */
  setRainEnabled(enabled: boolean): void {
    this.weather.rainEnabled = enabled;
    this.rainPoints.visible = enabled;
    if (this.pavedRoadMaterial) {
      this.pavedRoadMaterial.roughness = enabled ? 0.16 : 0.9;
      this.pavedRoadMaterial.metalness = enabled ? 0.55 : 0.0;
    }
  }

  /**
   * Toggles atmospheric fog and base density.
   */
  setFogEnabled(enabled: boolean, density = 0.0042): void {
    this.weather.fogEnabled = enabled;
    this.weather.fogDensity = density;
    this.applyLighting(this.sunLight.target.position.x, this.sunLight.target.position.z);
  }

  /**
   * Returns a snapshot of the current weather state.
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

  private samplePreset(): {
    skyTop: THREE.Color;
    skyHorizon: THREE.Color;
    sunColor: THREE.Color;
    ambientSky: THREE.Color;
    fogColor: THREE.Color;
    sunIntensity: number;
    ambientIntensity: number;
    fogDensity: number;
  } {
    const h = this.gameHour;
    let a = PRESETS[PRESETS.length - 1];
    let b = PRESETS[0];
    let t = 0;

    for (let i = 0; i < PRESETS.length; i++) {
      const cur = PRESETS[i];
      const next = PRESETS[(i + 1) % PRESETS.length];
      const nextHour = next.hour <= cur.hour ? next.hour + 24 : next.hour;
      const cmpHour = h < cur.hour ? h + 24 : h;
      if (cmpHour >= cur.hour && cmpHour <= nextHour) {
        a = cur;
        b = next;
        t = (cmpHour - cur.hour) / Math.max(0.01, nextHour - cur.hour);
        break;
      }
    }

    return {
      skyTop: a.skyTop.clone().lerp(b.skyTop, t),
      skyHorizon: a.skyHorizon.clone().lerp(b.skyHorizon, t),
      sunColor: a.sunColor.clone().lerp(b.sunColor, t),
      ambientSky: a.ambientSky.clone().lerp(b.ambientSky, t),
      fogColor: a.fogColor.clone().lerp(b.fogColor, t),
      sunIntensity: THREE.MathUtils.lerp(a.sunIntensity, b.sunIntensity, t),
      ambientIntensity: THREE.MathUtils.lerp(a.ambientIntensity, b.ambientIntensity, t),
      fogDensity: THREE.MathUtils.lerp(a.fogDensity, b.fogDensity, t)
    };
  }

  private applyLighting(centerX: number, centerZ: number): void {
    const p = this.samplePreset();
    const sunAngle = ((this.gameHour - 6) / 24) * Math.PI * 2;
    const sunDir = new THREE.Vector3(
      Math.cos(sunAngle),
      Math.max(0.08, Math.sin(sunAngle)),
      -0.42
    ).normalize();

    this.skyUniforms.uTopColor.value.copy(p.skyTop);
    this.skyUniforms.uHorizonColor.value.copy(p.skyHorizon);
    this.skyUniforms.uSunDir.value.copy(sunDir);

    this.sunLight.position.set(
      centerX + sunDir.x * 140,
      Math.max(16, sunDir.y * 160),
      centerZ + sunDir.z * 140
    );
    this.sunLight.color.copy(p.sunColor);
    this.sunLight.intensity = p.sunIntensity;

    this.hemiLight.color.copy(p.ambientSky);
    this.hemiLight.intensity = Math.max(0.55, p.ambientIntensity);

    const nightFactor = THREE.MathUtils.clamp(1 - p.sunIntensity / 1.1, 0, 1);
    (this.stars.material as THREE.PointsMaterial).opacity = nightFactor * 0.85;
    this.windowMaterial.emissiveIntensity = 0.12 + nightFactor * 1.15;
    this.lampBulbMaterial.emissiveIntensity = 0.2 + nightFactor * 1.65;
    this.lampConeMat.opacity = nightFactor * 0.14;

    if (this.weather.fogEnabled) {
      const harborBoost = centerZ > 142 ? 35 : 0;
      const rainBoost = this.weather.rainEnabled ? 85 : 0;
      const fogNear = Math.max(40, 130 - harborBoost - rainBoost);
      const fogFar = Math.max(220, 540 - harborBoost * 2 - rainBoost * 2);
      this.scene.fog = new THREE.Fog(p.fogColor.getHex(), fogNear, fogFar);
    } else {
      this.scene.fog = null;
    }

    // Update pooled 14 nearest street-lamp PointLights
    if (this.lampPositions.length > 0 && nightFactor > 0.1) {
      const sorted = this.lampPositions
        .map((lp) => ({
          lp,
          d2: (lp.x - centerX) * (lp.x - centerX) + (lp.z - centerZ) * (lp.z - centerZ)
        }))
        .sort((a, b) => a.d2 - b.d2);

      for (let i = 0; i < this.lampPool.length; i++) {
        const pl = this.lampPool[i];
        const entry = sorted[i];
        if (entry && entry.d2 < 85 * 85) {
          pl.position.set(entry.lp.x, 4.4, entry.lp.z);
          pl.intensity = nightFactor * 12;
        } else {
          pl.intensity = 0;
        }
      }
    } else {
      for (const pl of this.lampPool) {
        pl.intensity = 0;
      }
    }
  }
}
