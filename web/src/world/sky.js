// Day and night over Lyon: sun path at 45.76° N, sky gradient, fog, and the
// lights that follow the player so shadows stay sharp where it matters.

import * as THREE from 'three';
import { clamp, lerp } from '../util.js';
import { reliefAt } from './relief.js';

const LAT = (45.76 * Math.PI) / 180;

// A day as saved (local, YYYY-MM-DD), and as the phone shows it.
export const dateKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const JOURS = ['Dimanche', 'Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi'];
const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
export const dateLabel = (d) => `${JOURS[d.getDay()]} ${d.getDate() === 1 ? '1er' : d.getDate()} ${MOIS[d.getMonth()]}`;

export class Sky {
  constructor(scene) {
    this.scene = scene;
    this.time = 10.5; // hours
    this.dayLength = 18 * 60; // real seconds for 24 game hours
    // The game's calendar starts on the player's own day (shops keep their
    // real weekly hours, see openingHours.js).
    this.date = new Date();
    this.date.setHours(12, 0, 0, 0);
    this.lastTime = this.time;
    this.sun = new THREE.DirectionalLight(0xffffff, 3);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const sc = this.sun.shadow.camera;
    sc.left = -70; sc.right = 70; sc.top = 70; sc.bottom = -70;
    sc.near = 1; sc.far = 400;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.04;
    scene.add(this.sun, this.sun.target);
    this.hemi = new THREE.HemisphereLight(0xbcd4ff, 0x8a7a66, 1.1);
    scene.add(this.hemi);
    this.fog = new THREE.Fog(0xc8d6e6, 200, 2200);
    scene.fog = this.fog;

    this.uniforms = {
      top: { value: new THREE.Color() },
      horizon: { value: new THREE.Color() },
      sunDir: { value: new THREE.Vector3() },
      sunColor: { value: new THREE.Color() },
      night: { value: 0 },
      time: { value: 0 },
      ground: { value: new THREE.Color(0x4a4640) },
      cloudCol: { value: new THREE.Color(1, 1, 1) },
      overcast: { value: 0 },
      flash: { value: 0 },
      envLight: { value: 0 }, // 1 while captured as the light of the scene (graphics.js)
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position.z = gl_Position.w; }`,
      fragmentShader: `uniform vec3 top; uniform vec3 horizon; uniform vec3 sunDir; uniform vec3 sunColor; uniform float night; uniform float time; uniform vec3 ground; uniform vec3 cloudCol; uniform float overcast; uniform float flash; uniform float envLight; varying vec3 vDir;
        float hash(vec3 p){ p = fract(p*0.3183099+.1); p*=17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
        float h2(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float n2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
          return mix(mix(h2(i), h2(i+vec2(1,0)), f.x), mix(h2(i+vec2(0,1)), h2(i+vec2(1,1)), f.x), f.y); }
        float fbm(vec2 p){ float v = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { v += a * n2(p); p = p * 2.03 + 17.1; a *= 0.5; } return v; }
        void main(){
          vec3 d = normalize(vDir);
          float h = clamp(d.y, -0.2, 1.0);
          vec3 col = mix(horizon, top, pow(max(h,0.0), 0.55));
          float s = max(dot(d, sunDir), 0.0);
          col += sunColor * (pow(s, 900.0) * 6.0 + pow(s, 12.0) * 0.25 + pow(s, 3.0) * 0.08);
          // Clouds: a drifting fbm layer projected on a dome.
          if (d.y > 0.0) {
            vec2 uv = d.xz / (d.y + 0.12) * 1.6 + vec2(time * 0.004, time * 0.0015);
            float c = fbm(uv);
            float cover = smoothstep(0.52 - 0.5 * overcast, 0.78 - 0.4 * overcast, c) * smoothstep(0.0, 0.18, d.y);
            float shade = 0.75 + 0.35 * fbm(uv * 1.7 + 3.0) - 0.22 * overcast * fbm(uv * 0.6 + 7.0);
            vec3 cc = cloudCol * shade + sunColor * pow(s, 6.0) * 0.6;
            col = mix(col, cc, cover * (0.85 + 0.15 * overcast));
            col += vec3(0.75, 0.8, 1.0) * flash * (0.4 + cover);
          }
          if (night > 0.5 && overcast < 0.9) {
            float st = hash(floor(d*400.0));
            col += vec3(step(0.9991, st) * (0.35 + 0.65 * fract(st * 977.0))) * (night-0.5) * 1.6 * smoothstep(0.12,0.45,d.y) * (1.0 - overcast);
          }
          col = mix(col, ground, smoothstep(0.0, 0.12, -d.y));
          // As a light source the blue is half as deep: the sky's display
          // colour is a photograph's, but its light (zenith about 1:1.8:3
          // in linear red:green:blue) would otherwise turn the shade navy.
          col = mix(vec3(dot(col, vec3(0.2126, 0.7152, 0.0722))), col, 1.0 - 0.5 * envLight);
          gl_FragColor = vec4(col, 1.0);
        }`,
    });
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(1500, 32, 16), mat);
    this.dome.renderOrder = -1;
    this.dome.userData.noAO = true;
    scene.add(this.dome);
    this.moon = new THREE.DirectionalLight(0x8899cc, 0);
    scene.add(this.moon, this.moon.target);
    this.night = 0;
    // Set by the weather: 0 clear → 1 low grey sky; rain 0..1; lightning.
    this.overcast = 0;
    this.rain = 0;
    this.flash = 0;
    this.fogK = 0; // Lyon's river fog, 0..1 (weather.js)
  }

  get hours() { return this.time; }
  // Monday 0 … Sunday 6.
  get weekday() { return (this.date.getDay() + 6) % 7; }
  nextDay() { this.date.setDate(this.date.getDate() + 1); }
  label() {
    const h = Math.floor(this.time), m = Math.floor((this.time - h) * 60);
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }

  update(dt, focus) {
    // Past midnight: by the clock, or by a jump (sleeping, a taxi ride).
    if (this.time < this.lastTime - 12) this.nextDay();
    const t = this.time + (dt * 24) / this.dayLength;
    if (t >= 24) this.nextDay();
    this.time = t % 24;
    this.lastTime = this.time;
    // Simple solar model for late spring.
    const decl = (18 * Math.PI) / 180;
    const ha = ((this.time - 12) / 12) * Math.PI;
    const alt = Math.asin(Math.sin(LAT) * Math.sin(decl) + Math.cos(LAT) * Math.cos(decl) * Math.cos(ha));
    let az = Math.atan2(Math.sin(ha), Math.cos(ha) * Math.sin(LAT) - Math.tan(decl) * Math.cos(LAT));
    // az: 0 = south, positive west. Scene: +X east, +Z south.
    const dir = new THREE.Vector3(-Math.sin(az) * Math.cos(alt), Math.sin(alt), Math.cos(az) * Math.cos(alt));
    const day = clamp((Math.sin(alt) + 0.08) / 0.3, 0, 1);
    const golden = clamp(1 - Math.abs(Math.sin(alt) - 0.08) / 0.18, 0, 1);
    this.night = 1 - day;

    // The sun warms as it sinks (longer path through the air): white at
    // midday, cream in the afternoon, gold and then orange near the horizon.
    const high = Math.pow(clamp((Math.sin(alt) - 0.02) / 0.62, 0, 1), 0.7);
    const sunCol = new THREE.Color(1, 0.55, 0.28).lerp(new THREE.Color(1, 0.84, 0.62), clamp(high * 2.2, 0, 1)).lerp(new THREE.Color(1, 0.97, 0.92), clamp(high * 1.6 - 0.6, 0, 1));
    this.sun.color.copy(sunCol);
    const oc = this.overcast;
    // Clouds turn the sun into a soft, even light.
    // (and fog drowns it: a white disc at most, no shadows to speak of)
    this.sun.intensity = 3.3 * day * (1 - 0.85 * oc) * (1 - 0.85 * this.fogK);
    const fx = focus.x, fz = focus.z;
    // (on the slopes the city is drawn raised: relief.js)
    const fy = reliefAt(fx, fz);
    this.sun.position.set(fx + dir.x * 200, fy + Math.max(dir.y, 0.05) * 200, fz + dir.z * 200);
    this.sun.target.position.set(fx, fy, fz);
    // (The sun keeps casting: switching castShadow would make every
    // material recompile its shaders. Once it gives no light its map is
    // no longer redrawn: it no longer shows.)
    this.sun.shadow.autoUpdate = this.sun.intensity > 0;

    this.moon.intensity = 0.34 * this.night;
    this.moon.position.set(fx - 80, 160, fz + 60);
    this.moon.target.position.set(fx, 0, fz);

    const dayTop = new THREE.Color(0x4f86c9), dayHor = new THREE.Color(0xcfe0ee);
    // A city night: the sky over Lyon glows with its own lamps, brownish-orange
    // low down, dark grey-blue overhead, and only the brightest stars show.
    const dusk = new THREE.Color(0xf29a62), nightTop = new THREE.Color(0x080b12), nightHor = new THREE.Color(0x2c2623);
    const top = nightTop.clone().lerp(dayTop, day);
    const hor = nightHor.clone().lerp(dayHor, day).lerp(dusk, golden * 0.7 * (1 - oc * 0.7));
    // Overcast: the blue drains into a low grey ceiling.
    // At night the cloud base glows with the city's sodium light.
    // (A low cloud base over a city reflects its lamps: brighter and warmer
    // than a clear night sky, most of all towards the horizon.)
    top.lerp(new THREE.Color(0x221b16).lerp(new THREE.Color(0x737b85), day), oc * 0.92);
    hor.lerp(new THREE.Color(0x4a3727).lerp(new THREE.Color(0x9ea4ab), day), oc * 0.85);
    // Fog: one milky grey from the street to the zenith (sodium-brown at
    // night, lit from inside by the lamps).
    const fk = this.fogK;
    if (fk > 0) {
      const fogCol = new THREE.Color(0x3b342d).lerp(new THREE.Color(0xb4b8bb), day);
      hor.lerp(fogCol, fk);
      top.lerp(fogCol.clone().multiplyScalar(0.92), fk * 0.9);
    }
    this.uniforms.top.value.copy(top);
    this.uniforms.horizon.value.copy(hor);
    this.uniforms.sunDir.value.copy(dir);
    this.uniforms.sunColor.value.copy(sunCol).multiplyScalar(day * (1 - 0.9 * oc) * (1 - fk));
    this.uniforms.night.value = this.night;
    this.uniforms.time.value += dt * 60;
    this.uniforms.ground.value.copy(new THREE.Color(0x0c0c10).lerp(new THREE.Color(0x5a554c), day));
    this.uniforms.cloudCol.value.copy(new THREE.Color(0x272320).lerp(new THREE.Color(0xf4f2ee), day)).lerp(new THREE.Color(0xffb27a), golden * 0.5 * (1 - oc));
    this.uniforms.cloudCol.value.lerp(new THREE.Color(0x231d19).lerp(new THREE.Color(0x8e939a), day), oc * 0.8);
    if (fk > 0) this.uniforms.cloudCol.value.lerp(hor, fk * 0.85);
    this.uniforms.overcast.value = oc;
    this.uniforms.flash.value = this.flash;
    this.dome.position.set(fx, 0, fz);

    // At night the streets bounce the sodium lamps back up: a warm glow from below.
    // By day the fill is the sky plus the light thrown back by the sunlit
    // facades and pavement round a street: barely cool, and with the sky
    // probe it gives open shade about a sixth of the sunlit light (measured
    // on the Bellecour slabs at 15h; it was 7 %, navy and murky).
    this.hemi.intensity = lerp(0.38 + 0.12 * oc, lerp(0.75, 1.0, oc), day) + this.flash * 1.8;
    this.hemi.color.copy(new THREE.Color(0x3a4a78).lerp(new THREE.Color(0xdce5f2), day)).lerp(new THREE.Color(0xa88e74).lerp(new THREE.Color(0x9aa3ad), day).multiplyScalar(lerp(0.45, 1, day)), oc * 0.7);
    // Light bounced up from the sunlit street: warm and as bright as the sun is.
    this.hemi.groundColor.copy(new THREE.Color(0x4a3524).lerp(new THREE.Color(0x8a7a66), day)).lerp(new THREE.Color(0xd8b48c).multiply(sunCol), day * (1 - oc) * 0.6);
    this.fog.color.copy(hor);
    // Aerial perspective: the haze starts close and builds slowly, so the
    // far end of a street and the Fourvière hill fade into blue.
    this.fog.near = lerp(lerp(60, 70, day), 25, this.rain * 0.9);
    this.fog.far = lerp(lerp(1100, 2100, day), 480, this.rain * 0.85);
    // The same air for the post pass (render/atmosphere.js): extinction per
    // metre at street level; a little thicker by night, much in the rain.
    this.hazeBeta = lerp(lerp(0.0008, 0.00055, day), 0.0026, this.rain * 0.85);
    if (this.fogK > 0) {
      // In the fog the far side of a square is a grey ghost, and beyond
      // a hundred metres nothing at all.
      const k = this.fogK;
      this.fog.near = lerp(this.fog.near, 2, k);
      this.fog.far = lerp(this.fog.far, 115, k);
      this.hazeBeta = lerp(this.hazeBeta, 0.017, k);
    }
    this.day = day;
    return { day, night: this.night, golden };
  }
}
