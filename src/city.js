// Commit city: a year of contributions in 3D.
// Bundled to assets/js/city.min.js by `npm run build:js` and loaded only by /stats/.
import {
  BoxGeometry, InstancedBufferAttribute, InstancedMesh, Matrix4, OrthographicCamera,
  Raycaster, Scene, ShaderMaterial, Vector2, Vector3, WebGLRenderer,
} from 'three';

const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const plural = (n) => `${n} contribution${n === 1 ? '' : 's'}`;
const sum = (list) => list.reduce((n, d) => n + d.count, 0);
const mix = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);
// '#0c1119', or '#fff' once the stylesheet is minified
const hex = (v) => {
  const long = v.length === 4 ? v.replace(/[^#]/g, '$&$&') : v;
  return [1, 3, 5].map((i) => parseInt(long.slice(i, i + 2), 16) / 255);
};

function readDays(contributions) {
  return ((contributions && contributions.weeks) || []).flat().map((d) => {
    const at = new Date(`${d.date}T00:00:00Z`);
    return {
      ...d, dow: at.getUTCDay(), dom: at.getUTCDate(), month: at.getUTCMonth(), key: d.date.slice(0, 7),
      short: `${MONTH[at.getUTCMonth()]} ${at.getUTCDate()}`,
      name: `${DAY[at.getUTCDay()]}, ${MONTH[at.getUTCMonth()]} ${at.getUTCDate()}, ${at.getUTCFullYear()}`,
    };
  });
}
// a year of days can start and end in the same month, so the older one carries its year
const monthName = (key, i, keys) => MONTH[+key.slice(5) - 1] + (i === 0 && keys.length > 12 ? ` '${key.slice(2, 4)}` : '');
const best = (list) => list.reduce((b, d, i) => (d.count > list[b].count ? i : b), 0);

// One block a day, taller for busier days.
//   items   one per block: { count, name, tint(colors), size: [w, h, d] }
//   views   name -> (narrow) => ({ spots: [[x, y, z], ...], labels: [{ text, at: [x, y, z], top? }] })
function city(days) {
  const top = best(days);
  const tall = (n) => (n ? 0.35 + Math.sqrt(n) * 1.05 : 0.12);
  const steps = [0, 0.28, 0.52, 0.76, 1]; // as .contrib-cell in tailwind.css
  const items = days.map((d, i) => ({
    count: d.count, name: d.name, size: [0.86, tall(d.count), 0.86],
    tint: (c) => (i === top ? c.amber : mix(mix(c.panel2, c.fg, 0.06), c.term, steps[d.level])),
  }));
  const flag = (spots) => ({ text: `best day ${days[top].count}`, at: [spots[top][0], items[top].size[1] + 0.4, spots[top][2]], top: true });
  const keys = [...new Set(days.map((d) => d.key))];
  return {
    items, pitch: 0.62, yaw: 0.7,
    views: {
      // a calendar page for each month, laid out as city blocks
      months(narrow) {
        const cols = narrow ? 3 : 5;
        const at = keys.map((_, i) => [(i % cols) * 9.5, Math.floor(i / cols) * 9.5]);
        const spots = days.map((d) => {
          const [x, z] = at[keys.indexOf(d.key)];
          return [x + d.dow, 0, z + Math.floor((d.dom - 1 + ((d.dow - d.dom + 1) % 7 + 7) % 7) / 7)];
        });
        return { spots, labels: [flag(spots), ...keys.map((k, i) => ({ text: `${monthName(k, i, keys)} ${sum(days.filter((d) => d.key === k))}`, at: [at[i][0] + 3, 0, at[i][1] + 6.6] }))] };
      },
      // the heatmap itself: weeks across, weekdays down
      year(narrow) {
        let week = -1;
        const spots = days.map((d, i) => { if (!i || d.dow === 0) week += 1; return narrow ? [d.dow, 0, week] : [week, 0, d.dow]; });
        const beside = ([x, , z]) => (narrow ? [-2.5, 0, z] : [x, 0, 7.8]);
        return { spots, labels: [flag(spots), ...days.flatMap((d, i) => (d.dom <= 7 && d.dow === 6 ? [{ text: MONTH[d.month], at: beside(spots[i]) }] : []))] };
      },
      // one street for each weekday, busiest days first
      weekdays(narrow) {
        const spots = [];
        const labels = DAY.map((name, dow) => {
          const row = days.map((d, i) => [d, i]).filter(([d]) => d.dow === dow).sort((a, b) => b[0].count - a[0].count);
          row.forEach(([, i], n) => { spots[i] = narrow ? [dow * 4, 0, -n] : [n, 0, dow * 5]; });
          return { text: `${name} ${sum(row.map(([d]) => d))}`, at: narrow ? [dow * 4, 0, 2.4] : [-4, 0, dow * 5] };
        });
        return { spots, labels };
      },
    },
  };
}

// root holds: .city-stage > canvas, .city-readout, [data-city-view] buttons and [data-city-replay]
function mount(root, contributions) {
  const days = readDays(contributions);
  if (!days.length) throw new Error('no contribution data');
  const { items, views, pitch, yaw: facing } = city(days);

  const box = root.querySelector('.city-stage');
  const canvas = box.querySelector('canvas');
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  const scene = new Scene();
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 400);

  const geometry = new BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  const attribute = (name, width) => {
    const a = new InstancedBufferAttribute(new Float32Array(items.length * width), width);
    geometry.setAttribute(name, a);
    return a;
  };
  const tint = attribute('tint', 3);
  const lit = attribute('lit', 1);
  const material = new ShaderMaterial({
    uniforms: {
      ground: { value: new Vector3() }, dusk: { value: new Vector3() }, deep: { value: 1 }, glow: { value: new Vector3() },
    },
    vertexShader: `
      attribute vec3 tint; attribute float lit;
      varying vec3 vTint, vPos, vFace, vSize; varying float vLit;
      void main() {
        vTint = tint; vLit = lit; vPos = position; vFace = normal;
        vSize = vec3(instanceMatrix[0][0], instanceMatrix[1][1], instanceMatrix[2][2]);
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.);
      }`,
    // flat faces, with an outline of the same width however tall the block is
    fragmentShader: `
      uniform vec3 ground, dusk, glow; uniform float deep;
      varying vec3 vTint, vPos, vFace, vSize; varying float vLit;
      void main() {
        vec3 d = vec3(.5 - abs(vPos.x), min(vPos.y, 1. - vPos.y), .5 - abs(vPos.z)) * vSize;
        vec3 n = abs(vFace);
        float e = n.x > .5 ? min(d.y, d.z) : n.y > .5 ? min(d.x, d.z) : min(d.x, d.y);
        float w = fwidth(e);
        vec3 face = n.y > .5 ? vTint : mix(vTint, dusk, (n.x > .5 ? .62 : .4) * deep);
        face = mix(face, glow, vLit * .6);
        gl_FragColor = vec4(mix(mix(vTint, ground, .72), face, smoothstep(.03, .03 + w * 1.5, e)), 1.);
      }`,
  });
  const mesh = new InstancedMesh(geometry, material, items.length);
  mesh.frustumCulled = false;
  scene.add(mesh);

  function paint() {
    const css = getComputedStyle(root);
    const colors = Object.fromEntries(['panel', 'panel2', 'term', 'amber', 'fg'].map((k) => [k, hex(css.getPropertyValue(`--c-${k}`).trim())]));
    items.forEach((o, i) => tint.setXYZ(i, ...o.tint(colors)));
    tint.needsUpdate = true;
    const u = material.uniforms;
    u.ground.value.set(...colors.panel);
    // sides fall away toward the page when it is dark, toward the text colour when it is light
    const light = colors.panel[1] > 0.5;
    u.dusk.value.set(...(light ? colors.fg : colors.panel));
    u.deep.value = light ? 0.5 : 1;
    u.glow.value.set(...colors.fg);
    wake();
  }

  // every block springs toward its place: x, y, z, height
  const blocks = items.map(() => ({ p: [0, 0, 0, 0], v: [0, 0, 0, 0], wait: 0 }));
  let view = Object.keys(views)[0];
  let plan;
  let labels = [];
  let yaw = facing;
  let yawTo = yaw;
  let wasNarrow = null;
  let hot = -1;
  let raf = 0;
  let last = 0;
  let size = [0, 0];
  let frame = null; // what the camera shows: centre x, centre y, half height

  // the smallest view that holds every block and label from this angle
  function framing() {
    const [s, c, sp, cp] = [Math.sin(yawTo), Math.cos(yawTo), Math.sin(pitch), Math.cos(pitch)];
    let [l, r, b, t] = [Infinity, -Infinity, Infinity, -Infinity];
    const add = (x, y, z) => {
      const [u, v] = [x * c - z * s, y * cp - (x * s + z * c) * sp];
      l = Math.min(l, u); r = Math.max(r, u); b = Math.min(b, v); t = Math.max(t, v);
    };
    plan.spots.forEach(([x, y, z], i) => { add(x, y, z); add(x, y + items[i].size[1], z); });
    plan.labels.forEach(({ at }) => add(...at));
    const pad = size[0] < 640 ? [8, 22] : [34, 26]; // room for labels at the edges, in px
    const half = Math.max((t - b) / 2 / (1 - (pad[1] * 2) / size[1]), ((r - l) / 2 / (1 - (pad[0] * 2) / size[0])) * (size[1] / size[0]));
    return [(l + r) / 2, (t + b) / 2, half];
  }

  function arrange(next, grow) {
    view = next;
    const narrow = size[0] < 640;
    if (narrow !== wasNarrow) { yawTo = narrow ? 0.34 : facing; yaw = yawTo; wasNarrow = narrow; }
    plan = views[view](narrow);
    labels.forEach((o) => o.el.remove());
    labels = plan.labels.map((o) => {
      const el = document.createElement('span');
      el.className = `city-label${o.top ? ' city-label-best' : ''}`;
      el.textContent = o.text;
      box.append(el);
      return { ...o, el, w: el.offsetWidth, h: el.offsetHeight };
    });
    const step = 2 / items.length;
    blocks.forEach((b, i) => {
      b.wait = calm ? 0 : grow ? i * step : (i % 40) * 0.004;
      if (!grow) return;
      const [x, y, z] = plan.spots[i];
      b.p = [x, y, z, 0];
      b.v = [0, 0, 0, 0];
    });
    for (const el of root.querySelectorAll('[data-city-view]')) el.setAttribute('aria-pressed', String(el.dataset.cityView === view));
    if (grow || !frame) frame = framing();
    wake();
  }

  const matrix = new Matrix4();
  const point = new Vector3();
  function draw(now) {
    raf = 0;
    const dt = Math.min(0.033, (now - last) / 1000 || 0.016);
    last = now;
    let busy = false;
    const ease = (from, to, rate, tiny) => {
      if (calm || Math.abs(to - from) < tiny) return to;
      busy = true;
      return from + (to - from) * Math.min(1, dt * rate);
    };
    yaw = ease(yaw, yawTo, 10, 0.001);
    const want = framing();
    frame = frame.map((v, i) => ease(v, want[i], 6, 0.005));

    blocks.forEach((b, i) => {
      const [w, h, d] = items[i].size;
      const to = [...plan.spots[i], h];
      if (b.wait > 0) { b.wait -= dt; busy = true; } else {
        for (let k = 0; k < 4; k += 1) {
          if (calm) { b.p[k] = to[k]; continue; }
          b.v[k] += ((to[k] - b.p[k]) * 120 - b.v[k] * 15) * dt;
          b.p[k] += b.v[k] * dt;
          if (Math.abs(b.v[k]) > 0.01 || Math.abs(to[k] - b.p[k]) > 0.004) busy = true;
        }
      }
      const seen = b.p[3] > 0.001;
      matrix.makeScale(seen ? w : 0, seen ? b.p[3] : 0, seen ? d : 0).setPosition(b.p[0], b.p[1], b.p[2]);
      mesh.setMatrixAt(i, matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;

    const [cx, cy, half] = frame;
    const wide = (half * size[0]) / size[1];
    Object.assign(camera, { left: cx - wide, right: cx + wide, top: cy + half, bottom: cy - half });
    camera.updateProjectionMatrix();
    camera.position.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)).multiplyScalar(150);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();
    renderer.render(scene, camera);

    const placed = []; // the best day comes first, so it is never the label that gives way
    labels.forEach((o) => {
      point.set(...o.at).project(camera);
      const x = Math.max(0, Math.min(size[0] - o.w, ((point.x + 1) / 2) * size[0] - o.w / 2));
      const y = Math.max(0, Math.min(size[1] - o.h, ((1 - point.y) / 2) * size[1] - (o.top ? o.h : o.h / 2)));
      const clash = placed.some((q) => x < q.x + q.w + 4 && q.x < x + o.w + 4 && y < q.y + q.h && q.y < y + o.h);
      o.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
      o.el.style.visibility = clash ? 'hidden' : '';
      if (!clash) placed.push({ x, y, w: o.w, h: o.h });
    });
    if (busy) wake();
  }
  function wake() { if (!raf && size[0] && plan) raf = requestAnimationFrame(draw); }

  const readout = root.querySelector('.city-readout');
  const hint = readout.textContent;
  const ray = new Raycaster();
  function under(e) {
    if (!plan) return -1;
    const r = canvas.getBoundingClientRect();
    ray.setFromCamera(new Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), camera);
    mesh.computeBoundingSphere();
    const hit = ray.intersectObject(mesh)[0];
    return hit ? hit.instanceId : -1;
  }
  function pick(i) {
    if (i === hot) return;
    if (hot >= 0) lit.setX(hot, 0);
    if (i >= 0) lit.setX(i, 1);
    hot = i;
    lit.needsUpdate = true;
    readout.textContent = i < 0 ? hint : `${items[i].name}: ${plural(items[i].count)}`;
    wake();
  }

  let drag = null;
  canvas.addEventListener('pointerdown', (e) => {
    drag = { x: e.clientX, yaw: yawTo, moved: false };
    if (e.pointerType === 'mouse') canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (drag) {
      const dx = e.clientX - drag.x;
      if (Math.abs(dx) > 5) drag.moved = true;
      if (drag.moved) { yawTo = drag.yaw - dx * 0.007; wake(); }
    } else if (e.pointerType === 'mouse') pick(under(e));
  });
  canvas.addEventListener('pointerup', (e) => { if (drag && !drag.moved) pick(under(e)); drag = null; });
  canvas.addEventListener('pointercancel', () => { drag = null; });
  canvas.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse' && !drag) pick(-1); });

  for (const el of root.querySelectorAll('[data-city-view]')) el.addEventListener('click', () => arrange(el.dataset.cityView));
  root.querySelector('[data-city-replay]').addEventListener('click', () => arrange(view, true));

  new ResizeObserver(() => {
    const was = size[0] < 640;
    size = [box.clientWidth, box.clientHeight];
    if (!size[0]) return;
    renderer.setSize(size[0], size[1], false);
    if (plan && was !== size[0] < 640) arrange(view);
    if (plan) frame = framing();
    wake();
  }).observe(box);
  new MutationObserver(paint).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });

  paint();
  // build it when it is first seen
  const seen = new IntersectionObserver((entries) => {
    if (!entries.some((e) => e.isIntersecting) || !size[0]) return;
    seen.disconnect();
    // label widths depend on the web font
    document.fonts.ready.then(() => arrange(view, true));
  }, { threshold: 0.2 });
  size = [box.clientWidth, box.clientHeight];
  renderer.setSize(size[0], size[1], false);
  seen.observe(box);
}

const root = document.getElementById('city');
if (root) {
  try {
    mount(root, JSON.parse(document.getElementById('site-data').textContent).contributions);
  } catch (err) {
    // no WebGL or no data: the flat heatmap below shows the same days
    root.hidden = true;
    console.warn('commit city unavailable:', err.message);
  }
}
