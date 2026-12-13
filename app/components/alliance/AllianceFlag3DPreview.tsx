"use client";

import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { renderToStaticMarkup } from 'react-dom/server';
import { AllianceFlagConfig } from './types';
import AllianceFlagEmblem from './AllianceFlagEmblem';
import styles from './alliance.module.css';

function escapeXml(value: string) {
  return value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[char] as string));
}

function patternSvg(flag: AllianceFlagConfig) {
  const a = flag.accentColor;
  const b = flag.thirdColor || '#f8fafc';
  switch (flag.pattern) {
    case 'split-h': return `<rect width="640" height="210" fill="${a}"/>`;
    case 'split-v': return `<rect width="320" height="420" fill="${a}"/>`;
    case 'stripes-h': return Array.from({length:6},(_,i)=>`<rect y="${i*70}" width="640" height="35" fill="${i%2?a:b}"/>`).join('');
    case 'stripes-v': return Array.from({length:8},(_,i)=>`<rect x="${i*80}" width="40" height="420" fill="${i%2?a:b}"/>`).join('');
    case 'tricolor-h': return `<rect width="640" height="140" fill="${a}"/><rect y="280" width="640" height="140" fill="${b}"/>`;
    case 'tricolor-v': return `<rect width="213" height="420" fill="${a}"/><rect x="427" width="213" height="420" fill="${b}"/>`;
    case 'diagonal': return `<path d="M0 0H640L0 420Z" fill="${a}"/>`;
    case 'cross': return `<path d="M270 0h100v420H270zM0 160h640v100H0z" fill="${a}"/>`;
    case 'saltire': return `<path d="M0 0 70 0 640 350 640 420 570 420 0 70Z M570 0h70v70L70 420H0v-70Z" fill="${a}"/>`;
    case 'chevron': return `<path d="M0 0 260 210 0 420Z" fill="${a}"/>`;
    case 'canton': return `<rect width="250" height="210" fill="${a}"/>`;
    case 'border': return `<rect x="22" y="22" width="596" height="376" rx="5" fill="none" stroke="${a}" stroke-width="34"/>`;
    case 'checkered': return Array.from({length:8},(_,y)=>Array.from({length:12},(_,x)=>(x+y)%2===0?`<rect x="${x*54}" y="${y*54}" width="54" height="54" fill="${a}"/>`:'').join('')).join('');
    case 'sunburst': return Array.from({length:16},(_,i)=>`<path d="M320 210L${320+520*Math.cos(i*Math.PI/8)} ${210+520*Math.sin(i*Math.PI/8)}L${320+520*Math.cos((i+0.5)*Math.PI/8)} ${210+520*Math.sin((i+0.5)*Math.PI/8)}Z" fill="${a}"/>`).join('');
    case 'triangle': return `<path d="M0 0 360 210 0 420Z" fill="${a}"/>`;
    case 'fess': return `<rect y="145" width="640" height="130" fill="${a}"/>`;
    case 'pale': return `<rect x="220" width="200" height="420" fill="${a}"/>`;
    case 'gradient': return `<rect width="640" height="420" fill="url(#flagGradient)"/>`;
    default: return '';
  }
}

function buildFlagSvg(flag: AllianceFlagConfig) {
  const emblemMarkup = renderToStaticMarkup(<AllianceFlagEmblem emblem={flag.emblem} size={150} />);
  const emblemSvg = emblemMarkup.match(/<svg[\\s\\S]*?<\\/svg>/)?.[0] ?? '';
  const shapeClip = flag.shape === 'swallowtail'
    ? '0,0 640,0 500,210 640,420 0,420'
    : flag.shape === 'banner'
      ? '0,0 640,0 640,340 320,420 0,340'
      : flag.shape === 'shield'
        ? '52,0 588,0 640,76 640,260 320,420 0,260 0,76'
        : '0,0 640,0 640,420 0,420';
  const emblem = emblemSvg.replace('<svg width="150" height="150"', '<svg x="245" y="135" width="150" height="150"');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="420" viewBox="0 0 640 420">
    <defs><linearGradient id="flagGradient" x1="0" y1="0" x2="1" y2="1"><stop stop-color="${escapeXml(flag.backgroundColor)}"/><stop offset="1" stop-color="${escapeXml(flag.accentColor)}"/></linearGradient><clipPath id="flagShape"><polygon points="${shapeClip}"/></clipPath></defs>
    <g clip-path="url(#flagShape)"><rect width="640" height="420" fill="${escapeXml(flag.backgroundColor)}"/>${patternSvg(flag)}${flag.imageUrl ? `<image href="${escapeXml(flag.imageUrl)}" x="0" y="0" width="640" height="420" preserveAspectRatio="xMidYMid slice"/>` : emblem}</g>
  </svg>`;
}

export default function AllianceFlag3DPreview({ flag, className }: { flag: AllianceFlagConfig; className?: string }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<{ texture: THREE.Texture; material: THREE.MeshStandardMaterial; renderer: THREE.WebGLRenderer; camera: THREE.PerspectiveCamera; scene: THREE.Scene; geometry: THREE.PlaneGeometry; frame: number; resize: ResizeObserver; shader: { uniforms: { uTime: { value: number } } } | null } | null>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'low-power' });
    } catch {
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.6));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.setClearColor(0x000000, 0);
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 30);
    camera.position.set(0, 0.12, 4.5);
    scene.add(new THREE.AmbientLight(0xffffff, 1.55));
    const key = new THREE.DirectionalLight(0xffffff, 2.1);
    key.position.set(-2, 3, 4);
    scene.add(key);
    const rim = new THREE.DirectionalLight(0x80dfff, 1.1);
    rim.position.set(2, -1, -2);
    scene.add(rim);

    const geometry = new THREE.PlaneGeometry(2.7, 1.78, 72, 48);
    const material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.82, metalness: 0.015, side: THREE.DoubleSide, transparent: true, alphaTest: 0.015 });
    const mesh = new THREE.Mesh(geometry, material);
    scene.add(mesh);
    let shader: { uniforms: { uTime: { value: number } } } | null = null;
    material.onBeforeCompile = (program) => {
      program.uniforms.uTime = { value: 0 };
      program.vertexShader = program.vertexShader.replace('#include <common>', '#include <common>\\nuniform float uTime;');
      program.vertexShader = program.vertexShader.replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
        float crestWave = cos(uv.x * 7.4 - uTime * 2.15);
        objectNormal.z -= crestWave * 0.48 * uv.x;
        objectNormal.y -= sin(uv.x * 7.4 - uTime * 2.15) * 0.08 * uv.x;`);
      program.vertexShader = program.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        float waveA = sin(uv.x * 7.4 - uTime * 2.15);
        float waveB = sin(uv.x * 13.8 - uTime * 3.05 + uv.y * 2.0);
        transformed.z += (waveA * 0.18 + waveB * 0.045) * uv.x;
        transformed.y += waveA * 0.035 * uv.x;`);
      shader = program as unknown as { uniforms: { uTime: { value: number } } };
    };

    const resize = new ResizeObserver(() => {
      const width = Math.max(1, host.clientWidth);
      const height = Math.max(1, host.clientHeight);
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    });
    resize.observe(host);

    let active = true;
    const tick = () => {
      if (!active) return;
      if (shader) shader.uniforms.uTime.value = performance.now() / 1000;
      renderer.render(scene, camera);
      state.frame = requestAnimationFrame(tick);
    };
    const state = { texture: new THREE.Texture(), material, renderer, camera, scene, geometry, frame: 0, resize, shader };
    sceneRef.current = state;
    tick();

    return () => {
      active = false;
      cancelAnimationFrame(state.frame);
      resize.disconnect();
      state.texture.dispose();
      geometry.dispose();
      material.dispose();
      renderer.dispose();
      renderer.domElement.remove();
      sceneRef.current = null;
    };
  }, []);

  useEffect(() => {
    const state = sceneRef.current;
    if (!state) return;
    const svg = buildFlagSvg(flag);
    const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const image = new Image();
    image.onload = () => {
      if (!sceneRef.current) { URL.revokeObjectURL(url); return; }
      const texture = new THREE.Texture(image);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = 4;
      texture.needsUpdate = true;
      state.texture.dispose();
      state.texture = texture;
      state.material.map = texture;
      state.material.needsUpdate = true;
      URL.revokeObjectURL(url);
    };
    image.onerror = () => URL.revokeObjectURL(url);
    image.src = url;
    return () => URL.revokeObjectURL(url);
  }, [flag.backgroundColor, flag.accentColor, flag.thirdColor, flag.emblem, flag.pattern, flag.shape, flag.imageUrl]);

  return <div ref={hostRef} className={`${styles.allianceFlag3DStage} ${className ?? ''}`} aria-label="Dalğalanan bayraq önizləməsi" />;
}
