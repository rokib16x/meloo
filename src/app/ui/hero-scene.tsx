"use client";

import { useEffect, useRef } from "react";
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { APP_GLYPHS } from "./app-glyphs";

/** Floating app icons in soft light. Decorative: pointer parallax, pauses when hidden, still frame for reduced motion. */
export function HeroScene() {
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "low-power" });
    } catch {
      return; // no WebGL: the page still works without the scene
    }
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setClearColor(0x000000, 0);
    el.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
    camera.position.set(0, 0, 14);
    scene.add(new THREE.HemisphereLight(0xffffff, 0xb8b4d8, 1.35));
    const key = new THREE.DirectionalLight(0xffffff, 2.2);
    key.position.set(-4, 6, 8);
    scene.add(key);

    const geo = new RoundedBoxGeometry(1, 1, 0.22, 5, 0.22);
    const plane = new THREE.PlaneGeometry(1, 1);
    const disposables: { dispose(): void }[] = [geo, plane];
    const tiles: { g: THREE.Group; base: THREE.Vector3; phase: number; spin: number }[] = [];

    const names = Object.keys(APP_GLYPHS);
    const loader = new THREE.TextureLoader();
    names.forEach((name, i) => {
      const glyph = APP_GLYPHS[name]!;
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" width="256" height="256"><rect width="256" height="256" rx="58" fill="${glyph.color}"/><g fill="none" stroke="#fff" stroke-width="14" stroke-linecap="round" stroke-linejoin="round">${glyph.svg}</g></svg>`;
      const tex = loader.load("data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg));
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 4;
      const body = new THREE.MeshStandardMaterial({ color: glyph.color, roughness: 0.35, metalness: 0.05 });
      const face = new THREE.MeshBasicMaterial({ map: tex, transparent: true });
      disposables.push(tex, body, face);
      const g = new THREE.Group();
      g.add(new THREE.Mesh(geo, body));
      const f = new THREE.Mesh(plane, face);
      f.position.z = 0.112;
      f.scale.setScalar(0.98);
      g.add(f);
      // A loose ring-and-scatter arrangement that leaves the middle-left calm for the headline.
      const a = (i / names.length) * Math.PI * 2 + 0.4;
      const r = 2.4 + (i % 3) * 1.1;
      const base = new THREE.Vector3(Math.cos(a) * r * 1.25 + 6.4, Math.sin(a) * r * 0.9, -((i % 4) * 0.9));
      const s = 1.25 + (i % 3) * 0.3;
      g.scale.setScalar(s);
      g.position.copy(base);
      g.rotation.set(0.15, -0.3, ((i % 5) - 2) * 0.08);
      scene.add(g);
      tiles.push({ g, base, phase: i * 1.7, spin: 0.25 + (i % 4) * 0.08 });
    });

    const size = () => {
      const w = el.clientWidth || 1;
      const h = el.clientHeight || 1;
      renderer.setSize(w, h, false);
      renderer.domElement.style.width = "100%";
      renderer.domElement.style.height = "100%";
      camera.aspect = w / h;
      camera.position.z = w < 700 ? 22 : 15;
      camera.updateProjectionMatrix();
    };
    size();
    const ro = new ResizeObserver(size);
    ro.observe(el);

    const pointer = { x: 0, y: 0, tx: 0, ty: 0 };
    const move = (e: PointerEvent) => {
      pointer.tx = (e.clientX / window.innerWidth - 0.5) * 2;
      pointer.ty = (e.clientY / window.innerHeight - 0.5) * 2;
    };
    window.addEventListener("pointermove", move, { passive: true });

    let raf = 0;
    let visible = !document.hidden;
    const t0 = performance.now();
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      if (!visible) return;
      const t = (now - t0) / 1000;
      // Critically damped follow: the camera eases toward the pointer instead of tracking it rigidly.
      pointer.x += (pointer.tx - pointer.x) * 0.06;
      pointer.y += (pointer.ty - pointer.y) * 0.06;
      camera.position.x = pointer.x * 0.9;
      camera.position.y = -pointer.y * 0.6;
      camera.lookAt(0, 0, 0);
      for (const tl of tiles) {
        tl.g.position.y = tl.base.y + Math.sin(t * 0.6 + tl.phase) * 0.28;
        tl.g.rotation.y = -0.3 + Math.sin(t * tl.spin + tl.phase) * 0.35;
        tl.g.rotation.x = 0.15 + Math.cos(t * tl.spin * 0.8 + tl.phase) * 0.12;
      }
      renderer.render(scene, camera);
    };
    const vis = () => { visible = !document.hidden; };
    document.addEventListener("visibilitychange", vis);
    if (reduced) renderer.render(scene, camera);
    else raf = requestAnimationFrame(frame);
    // Textures arrive asynchronously; one more still frame once they have.
    const late = window.setTimeout(() => renderer.render(scene, camera), 400);

    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(late);
      ro.disconnect();
      window.removeEventListener("pointermove", move);
      document.removeEventListener("visibilitychange", vis);
      disposables.forEach((d) => d.dispose());
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, []);

  return <div ref={host} className="hero-scene" aria-hidden="true" />;
}
