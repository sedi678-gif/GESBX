"use client";

import React, { useEffect, useRef, useState } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import * as THREE from 'three';
import { AllianceFlagConfig } from './types';
import AllianceFlagEmblem from './AllianceFlagEmblem';
import styles from './alliance.module.css';

type Particle = {
  position: THREE.Vector3;
  previous: THREE.Vector3;
  acceleration: THREE.Vector3;
  pinned: boolean;
  original: THREE.Vector3;
};
type Link = { a: number; b: number; rest: number };
type Runtime = {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  geometry: THREE.PlaneGeometry;
  material: THREE.MeshStandardMaterial;
  particles: Particle[];
  links: Link[];
  frame: number;
  resize: ResizeObserver;
  host: HTMLDivElement;
};

const X_SEGMENTS = 32;
const Y_SEGMENTS = 21;
const FIXED_STEP = 1 / 60;
const DRAG = 0.985;

function drawFlagTexture(flag: AllianceFlagConfig, target: HTMLCanvasElement, done: () => void) {
  const width = 640;
  const height = 420;
  target.width = width;
  target.height = height;
  const ctx = target.getContext('2d');
  if (!ctx) { done(); return; }
  ctx.clearRect(0, 0, width, height);

  ctx.save();
  ctx.beginPath();
  const shape = flag.shape ?? 'rect';
  if (shape === 'swallowtail') {
    ctx.moveTo(0, 0); ctx.lineTo(width, 0); ctx.lineTo(500, 210);
    ctx.lineTo(width, height); ctx.lineTo(0, height);
  } else if (shape === 'banner') {
    ctx.moveTo(0, 0); ctx.lineTo(width, 0); ctx.lineTo(width, 340);
    ctx.lineTo(320, height); ctx.lineTo(0, 340);
  } else if (shape === 'shield') {
    ctx.moveTo(52, 0); ctx.lineTo(588, 0); ctx.lineTo(width, 76);
    ctx.lineTo(width, 260); ctx.lineTo(320, height); ctx.lineTo(0, 260); ctx.lineTo(0, 76);
  } else {
    ctx.rect(0, 0, width, height);
  }
  ctx.closePath();
  ctx.clip();

  const bg = flag.backgroundColor || '#1d4ed8';
  const accent = flag.accentColor || '#38bdf8';
  const third = flag.thirdColor || '#f8fafc';
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  switch (flag.pattern) {
    case 'split-h':
      ctx.fillStyle = accent; ctx.fillRect(0, 0, width, 210); break;
    case 'split-v':
      ctx.fillStyle = accent; ctx.fillRect(0, 0, 320, height); break;
    case 'stripes-h':
    case 'tricolor-h':
      for (let i = 0; i < (flag.pattern === 'tricolor-h' ? 3 : 6); i++) {
        ctx.fillStyle = i % 2 ? bg : accent;
        const stripe = height / (flag.pattern === 'tricolor-h' ? 3 : 6);
        ctx.fillRect(0, i * stripe, width, stripe + 1);
      }
      break;
    case 'stripes-v':
    case 'tricolor-v':
      for (let i = 0; i < (flag.pattern === 'tricolor-v' ? 3 : 8); i++) {
        ctx.fillStyle = i % 2 ? bg : accent;
        const stripe = width / (flag.pattern === 'tricolor-v' ? 3 : 8);
        ctx.fillRect(i * stripe, 0, stripe + 1, height);
      }
      break;
    case 'diagonal':
      ctx.fillStyle = accent; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(width, 0); ctx.lineTo(0, height); ctx.fill(); break;
    case 'cross':
      ctx.fillStyle = accent; ctx.fillRect(270, 0, 100, height); ctx.fillRect(0, 160, width, 100); break;
    case 'saltire':
      ctx.strokeStyle = accent; ctx.lineWidth = 74; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(width, height); ctx.moveTo(width, 0); ctx.lineTo(0, height); ctx.stroke(); break;
    case 'chevron':
      ctx.fillStyle = accent; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(260, 210); ctx.lineTo(0, height); ctx.fill(); break;
    case 'canton':
      ctx.fillStyle = accent; ctx.fillRect(0, 0, 250, 210); break;
    case 'border':
      ctx.strokeStyle = accent; ctx.lineWidth = 34; ctx.strokeRect(20, 20, width - 40, height - 40); break;
    case 'checkered':
      for (let y = 0; y < 8; y++) for (let x = 0; x < 12; x++) {
        if ((x + y) % 2 === 0) { ctx.fillStyle = accent; ctx.fillRect(x * 54, y * 54, 54, 54); }
      }
      break;
    case 'sunburst':
      ctx.fillStyle = accent;
      for (let i = 0; i < 16; i++) {
        ctx.beginPath(); ctx.moveTo(320, 210);
        ctx.arc(320, 210, 560, i * Math.PI / 8, (i + 0.5) * Math.PI / 8);
        ctx.closePath(); ctx.fill();
      }
      break;
    case 'triangle':
      ctx.fillStyle = accent; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(360, 210); ctx.lineTo(0, height); ctx.fill(); break;
    case 'fess':
      ctx.fillStyle = accent; ctx.fillRect(0, 145, width, 130); break;
    case 'pale':
      ctx.fillStyle = accent; ctx.fillRect(220, 0, 200, height); break;
    case 'gradient': {
      const gradient = ctx.createLinearGradient(0, 0, width, height);
      gradient.addColorStop(0, bg); gradient.addColorStop(1, accent);
      ctx.fillStyle = gradient; ctx.fillRect(0, 0, width, height); break;
    }
  }

  const finish = () => {
    if (!flag.imageUrl) {
      const markup = renderToStaticMarkup(<AllianceFlagEmblem emblem={flag.emblem} size={180} />);
      const svgStart = markup.indexOf('<svg');
      const openEnd = markup.indexOf('>', svgStart);
      const closeStart = markup.lastIndexOf('</svg>');
      if (svgStart >= 0 && openEnd >= 0 && closeStart > openEnd) {
        const isCrest = markup.includes('viewBox="0 0 100 100"');
        const viewBox = isCrest ? '0 0 100 100' : '0 0 24 24';
        const inner = markup.slice(openEnd + 1, closeStart);
        const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="180" height="180" viewBox="' + viewBox + '">' + inner + '</svg>';
        const icon = new Image();
        icon.onload = () => {
          ctx.drawImage(icon, 230, 120, 180, 180);
          ctx.restore();
          done();
        };
        icon.onerror = () => { ctx.restore(); done(); };
        icon.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
        return;
      }
    }
    ctx.restore();
    done();
  };

  if (flag.imageUrl) {
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.onload = () => {
      const coverScale = Math.max(width / image.width, height / image.height);
      const scale = coverScale * Math.max(1, Math.min(2.2, (flag.imageScale ?? 100) / 100));
      const drawWidth = image.width * scale;
      const drawHeight = image.height * scale;
      const offsetX = Math.max(-100, Math.min(100, flag.imageOffsetX ?? 0)) * width * 0.0035;
      const offsetY = Math.max(-100, Math.min(100, flag.imageOffsetY ?? 0)) * height * 0.0035;
      ctx.drawImage(image, (width - drawWidth) / 2 + offsetX, (height - drawHeight) / 2 + offsetY, drawWidth, drawHeight);

      const tintColors: Record<string, string> = {
        gold: '#f5b942', ice: '#7dd3fc', violet: '#a78bfa', crimson: '#e11d48',
      };
      const tint = flag.imageTint ? tintColors[flag.imageTint] : undefined;
      if (tint) {
        ctx.save();
        ctx.globalCompositeOperation = 'source-atop';
        ctx.globalAlpha = 0.24;
        ctx.fillStyle = tint;
        ctx.fillRect(0, 0, width, height);
        ctx.restore();
      }

      const frame = flag.imageFrame ?? 'gold';
      if (frame !== 'none') {
        const inset = 13;
        const colors: Record<string, string> = {
          gold: '#f6d889', silver: '#dbeafe', obsidian: '#64748b',
        };
        ctx.save();
        ctx.lineWidth = frame === 'obsidian' ? 18 : 14;
        ctx.strokeStyle = colors[frame] ?? colors.gold;
        ctx.shadowColor = colors[frame] ?? colors.gold;
        ctx.shadowBlur = frame === 'gold' ? 13 : 7;
        ctx.strokeRect(inset, inset, width - inset * 2, height - inset * 2);
        ctx.lineWidth = 2;
        ctx.strokeStyle = 'rgba(255,255,255,.72)';
        ctx.shadowBlur = 0;
        ctx.strokeRect(inset + 5, inset + 5, width - (inset + 5) * 2, height - (inset + 5) * 2);
        ctx.restore();
      }
      ctx.restore();
      done();
    };
    image.onerror = finish;
    image.src = flag.imageUrl;
  } else {
    finish();
  }
}

/**
 * FlagWaver-inspired cloth simulation.
 * The Verlet particles, structural/shear constraints and aerodynamic wind response
 * are adapted from krikienoid/flagwaver (MIT); see FLAGWAVER-LICENSE.txt.
 */
export default function AllianceFlagWaverPreview({ flag }: { flag: AllianceFlagConfig }) {
  const [webglReady, setWebglReady] = useState(false);
  const hostRef = useRef<HTMLDivElement>(null);
  const runtimeRef = useRef<Runtime | null>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'low-power' });
    } catch {
      setWebglReady(false);
      return;
    }
    setWebglReady(true);

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.25));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.setClearColor(0x000000, 0);
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 30);
    camera.position.set(0, 0.05, 4.6);
    scene.add(new THREE.AmbientLight(0xffffff, 1.25));
    const keyLight = new THREE.DirectionalLight(0xffffff, 2.1);
    keyLight.position.set(-2, 3, 4);
    scene.add(keyLight);
    const rimLight = new THREE.DirectionalLight(0x8bdcff, 0.75);
    rimLight.position.set(2, -1, -2);
    scene.add(rimLight);

    const geometry = new THREE.PlaneGeometry(2.8, 1.84, X_SEGMENTS, Y_SEGMENTS);
    const source = geometry.getAttribute('position') as THREE.BufferAttribute;
    source.setUsage(THREE.DynamicDrawUsage);
    const particles: Particle[] = [];
    for (let i = 0; i < source.count; i++) {
      const p = new THREE.Vector3().fromBufferAttribute(source, i);
      particles.push({
        position: p.clone(),
        previous: p.clone(),
        original: p.clone(),
        acceleration: new THREE.Vector3(),
        pinned: i % (X_SEGMENTS + 1) === 0,
      });
    }

    const links: Link[] = [];
    const indexAt = (x: number, y: number) => y * (X_SEGMENTS + 1) + x;
    const addLink = (a: number, b: number) => links.push({
      a, b, rest: particles[a].position.distanceTo(particles[b].position),
    });
    for (let y = 0; y <= Y_SEGMENTS; y++) {
      for (let x = 0; x <= X_SEGMENTS; x++) {
        if (x < X_SEGMENTS) addLink(indexAt(x, y), indexAt(x + 1, y));
        if (y < Y_SEGMENTS) addLink(indexAt(x, y), indexAt(x, y + 1));
        if (x < X_SEGMENTS && y < Y_SEGMENTS) {
          addLink(indexAt(x, y), indexAt(x + 1, y + 1));
          addLink(indexAt(x + 1, y), indexAt(x, y + 1));
        }
      }
    }

    const material = new THREE.MeshStandardMaterial({
      color: 0xffffff, roughness: 0.88, metalness: 0.015,
      side: THREE.DoubleSide, transparent: true, alphaTest: 0.015,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = false;
    scene.add(mesh);

    const runtime: Runtime = {
      renderer, scene, camera, geometry, material, particles, links,
      frame: 0, resize: new ResizeObserver(() => {}), host,
    };
    const resize = new ResizeObserver(() => {
      const w = Math.max(1, host.clientWidth);
      const h = Math.max(1, host.clientHeight);
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    });
    resize.observe(host);
    runtime.resize = resize;
    runtimeRef.current = runtime;

    let active = true;
    let previous = 0;
    let accumulator = 0;
    let elapsed = 0;
    const windDirection = new THREE.Vector3(0, 0, 1);
    const edgeA = new THREE.Vector3();
    const edgeB = new THREE.Vector3();
    const normal = new THREE.Vector3();
    const position = geometry.getAttribute('position') as THREE.BufferAttribute;
    const indices = geometry.getIndex();

    const step = (dt: number) => {
      elapsed += dt;
      for (const p of particles) {
        if (p.pinned) {
          p.position.copy(p.original);
          p.previous.copy(p.original);
          p.acceleration.set(0, 0, 0);
          continue;
        }
        const velocity = p.position.clone().sub(p.previous).multiplyScalar(DRAG);
        p.previous.copy(p.position);
        p.position.add(velocity);
        p.position.y -= 0.18 * dt * dt;
        p.acceleration.set(0, 0, 0);
      }

      // Aerodynamic pressure projected onto each cloth triangle (FlagWaver method).
      if (indices) {
        for (let i = 0; i < indices.count; i += 3) {
          const a = particles[indices.getX(i)];
          const b = particles[indices.getX(i + 1)];
          const c = particles[indices.getX(i + 2)];
          edgeA.subVectors(c.position, b.position);
          edgeB.subVectors(a.position, b.position);
          normal.crossVectors(edgeA, edgeB).normalize();
          const pressure = normal.dot(windDirection) * 0.00055;
          if (pressure <= 0) continue;
          const windPulse = 0.75 + 0.25 * Math.sin(elapsed * 1.6);
          const force = pressure * windPulse;
          if (!a.pinned) a.acceleration.addScaledVector(normal, force);
          if (!b.pinned) b.acceleration.addScaledVector(normal, force);
          if (!c.pinned) c.acceleration.addScaledVector(normal, force);
        }
      }

      for (const p of particles) {
        if (p.pinned) continue;
        p.position.addScaledVector(p.acceleration, dt * dt * 850);
        p.position.z += Math.sin(elapsed * 2.25 + p.original.x * 2.7 + p.original.y * 1.3) * 0.0018 * (p.original.x + 1.4);
        p.position.y += Math.sin(elapsed * 1.4 + p.original.x * 2.1) * 0.0006 * (p.original.x + 1.4);
        p.acceleration.set(0, 0, 0);
      }

      // Relax structural and shear constraints; pinned hoist edge remains fixed.
      for (let iteration = 0; iteration < 4; iteration++) {
        for (const link of links) {
          const a = particles[link.a];
          const b = particles[link.b];
          edgeA.subVectors(b.position, a.position);
          const distance = edgeA.length();
          if (distance < 1e-7) continue;
          const correction = edgeA.multiplyScalar((distance - link.rest) / distance * 0.5);
          if (!a.pinned) a.position.add(correction);
          if (!b.pinned) b.position.sub(correction);
        }
        for (const p of particles) if (p.pinned) p.position.copy(p.original);
      }
    };

    const animate = (now: number) => {
      if (!active) return;
      if (!previous) previous = now;
      accumulator += Math.min(0.05, (now - previous) / 1000);
      previous = now;
      while (accumulator >= FIXED_STEP) {
        step(FIXED_STEP);
        accumulator -= FIXED_STEP;
      }
      for (let i = 0; i < particles.length; i++) {
        const p = particles[i].position;
        position.setXYZ(i, p.x, p.y, p.z);
      }
      position.needsUpdate = true;
      geometry.computeVertexNormals();
      renderer.render(scene, camera);
      runtime.frame = requestAnimationFrame(animate);
    };
    runtime.frame = requestAnimationFrame(animate);

    return () => {
      active = false;
      cancelAnimationFrame(runtime.frame);
      resize.disconnect();
      material.map?.dispose();
      material.dispose();
      geometry.dispose();
      renderer.dispose();
      renderer.domElement.remove();
      runtimeRef.current = null;
      setWebglReady(false);
    };
  }, []);

  useEffect(() => {
    const runtime = runtimeRef.current;
    if (!runtime) return;
    const canvas = document.createElement('canvas');
    let cancelled = false;
    drawFlagTexture(flag, canvas, () => {
      if (cancelled || !runtimeRef.current) return;
      const texture = new THREE.CanvasTexture(canvas);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = Math.min(4, runtime.renderer.capabilities.getMaxAnisotropy());
      texture.needsUpdate = true;
      runtime.material.map?.dispose();
      runtime.material.map = texture;
      runtime.material.needsUpdate = true;
    });
    return () => { cancelled = true; };
  }, [flag.backgroundColor, flag.accentColor, flag.thirdColor, flag.emblem, flag.pattern, flag.shape, flag.imageUrl, flag.imageOffsetX, flag.imageOffsetY, flag.imageScale, flag.imageTint, flag.imageFrame]);

  return (
    <div className={styles.allianceFlagWaverStage} aria-label="FlagWaver 3D bayraq önizləməsi">
      {!webglReady && <div className={styles.allianceFlagWaverFallback} style={{ backgroundColor: flag.backgroundColor }} />}
      <div ref={hostRef} className={styles.allianceFlagWaverCanvas} />
    </div>
  );
}
