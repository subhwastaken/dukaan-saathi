"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import FuzzyCritterFooter from "@/components/ui/fuzzy-critter-footer";
import "./landing.css";

const HERO_VIDEO =
  "https://d8j0ntlcm91z4.cloudfront.net/user_38xzZboKViGWJOttwIXH07lWA1P/hf_20261021_093331_5998f443-1b9c-4b62-820c-8219c73c72c4.mp4";
const HERO_POSTER =
  "https://d8j0ntlcm91z4.cloudfront.net/user_38xzZboKViGWJOttwIXH07lWA1P/hf_20261021_093215_b7826239-e451-4e15-b42b-d6bcf9497a32.png";
const CLOUD_A =
  "https://d8j0ntlcm91z4.cloudfront.net/user_38xzZboKViGWJOttwIXH07lWA1P/hf_20261021_093216_44218665-b15e-4566-a2d4-2676ab03609d.png";
const CLOUD_B =
  "https://d8j0ntlcm91z4.cloudfront.net/user_38xzZboKViGWJOttwIXH07lWA1P/hf_20261021_093215_0f37c0c3-f82c-485b-87dd-5a35b75a8782.png";
const TREE =
  "https://d8j0ntlcm91z4.cloudfront.net/user_38xzZboKViGWJOttwIXH07lWA1P/hf_20261021_093215_95f11900-c4a0-49ad-bb2d-bb927dd594ee.png";
const NIGHT =
  "https://d8j0ntlcm91z4.cloudfront.net/user_38xzZboKViGWJOttwIXH07lWA1P/hf_20261021_093217_cc690198-ad8c-4127-8734-8485bd878351.png";

const GLASS_COORDS: ReadonlyArray<readonly [number, number]> = [
  [3, 64],
  [3, 71],
  [6.5, 71],
  [10, 71],
  [3, 78],
  [-1, 70],
  [45.5, 76],
  [49, 80],
  [49, 76],
  [52.5, 76],
  [86, 58],
  [86, 67],
  [82, 76],
  [89.5, 76],
  [86, 84],
];

const STATS_CARDS = [
  { label: "Seeded Kirana SKUs", to: 35, dec: 0, suf: "+", initial: "0+" },
  { label: "Indic Languages", to: 9, dec: 0, suf: "", initial: "0" },
  { label: "Ledger Math Accuracy", to: 100, dec: 0, suf: "%", initial: "0%" },
  { label: "Sarvam TTS TTFA", to: 300, dec: 0, suf: "ms", initial: "0ms" },
] as const;

const LOOP_STEPS = [
  {
    num: "1",
    colorVar: "var(--olive)",
    title: "Customer speaks",
    body: "Walk-in buyers talk naturally at the counter in Hindi, Hinglish, Kannada, or Tamil — or drop a voice note to @DukaanSaathi_Bot on Telegram.",
    cloud: CLOUD_B,
  },
  {
    num: "2",
    colorVar: "var(--green)",
    title: "Agents verify & match",
    body: "Raju checks live Neon inventory, suggests in-stock substitutes, enforces Khata credit limits, and routes approvals to the owner on Telegram.",
    cloud: CLOUD_A,
  },
  {
    num: "3",
    colorVar: "var(--lime)",
    title: "Instant settle or Khata",
    body: "Collect cash at the counter, flash a live Razorpay UPI or Card QR on screen, or record deterministic Bahi-Khata credit with 1-tap vendor approval.",
    cloud: CLOUD_B,
  },
] as const;

function splitElementWords(el: HTMLElement): () => void {
  const original = el.innerHTML;
  const walk = (node: Node) => {
    const children = Array.from(node.childNodes);
    for (const child of children) {
      if (child.nodeType === Node.TEXT_NODE) {
        const text = child.textContent || "";
        const frag = document.createDocumentFragment();
        const tokens = text.split(/(\s+)/);
        for (const tok of tokens) {
          if (!tok) continue;
          if (/^\s+$/.test(tok)) {
            frag.appendChild(document.createTextNode(tok));
          } else {
            const span = document.createElement("span");
            span.className = "w";
            span.textContent = tok;
            frag.appendChild(span);
          }
        }
        node.replaceChild(frag, child);
      } else if (child.nodeType === Node.ELEMENT_NODE) {
        const tag = (child as HTMLElement).tagName;
        if (tag !== "BR") walk(child);
      }
    }
  };
  walk(el);
  return () => {
    el.innerHTML = original;
  };
}

export default function LandingPage() {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const appRef = useRef<HTMLDivElement | null>(null);
  const backdropRef = useRef<HTMLDivElement | null>(null);
  const heroGlassRef = useRef<HTMLDivElement | null>(null);
  const loopStRef = useRef<ScrollTrigger | null>(null);
  const petalsRef = useRef<HTMLDivElement | null>(null);
  const panelRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const activatePanelDom = (idx: number) => {
    panelRefs.current.forEach((btn, i) => {
      if (!btn) return;
      const isAct = i === idx;
      btn.classList.toggle("is-active", isAct);
      btn.setAttribute("aria-expanded", String(isAct));
    });
  };

  useEffect(() => {
    const root = rootRef.current;
    const appEl = appRef.current;
    const backdropEl = backdropRef.current;
    const heroGlassEl = heroGlassRef.current;
    const petalsEl = petalsRef.current;
    if (!root || !appEl) return;

    gsap.registerPlugin(ScrollTrigger);
    ScrollTrigger.clearScrollMemory();
    const prevScrollRestoration =
      "scrollRestoration" in window.history
        ? window.history.scrollRestoration
        : null;
    if ("scrollRestoration" in window.history) {
      window.history.scrollRestoration = "manual";
    }
    if (!window.location.hash) {
      window.scrollTo(0, 0);
    }
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const isMobile = window.innerWidth <= 760;

    // 1. Word splitting with StrictMode-safe cleanup
    const restorers: Array<() => void> = [];
    root.querySelectorAll<HTMLElement>(".split").forEach((el) => {
      restorers.push(splitElementWords(el));
    });

    // 2. Grid squares in .sq-field containers
    const createdSqNodes: HTMLElement[] = [];
    root.querySelectorAll<HTMLElement>(".sq-field").forEach((field) => {
      const count = Number(field.dataset.count || 16);
      const used = new Set<string>();
      for (let i = 0; i < count; i++) {
        const col = Math.floor(Math.random() * 30);
        const row = Math.floor(Math.random() * 6);
        const key = `${col}:${row}`;
        if (used.has(key)) continue;
        used.add(key);
        const sq = document.createElement("div");
        sq.className = "grid-sq";
        sq.style.width = "46px";
        sq.style.height = "46px";
        sq.style.left = `${col * 48 - 10}px`;
        sq.style.top = `${row * 48 + 6}px`;
        sq.style.opacity = "0";
        field.appendChild(sq);
        createdSqNodes.push(sq);
      }
    });

    // 3. Hero frosted glass squares
    const createdGlassNodes: HTMLElement[] = [];
    if (heroGlassEl) {
      GLASS_COORDS.forEach(([x, y], idx) => {
        const g = document.createElement("div");
        g.className = "glass";
        g.style.left = `${x}%`;
        g.style.top = `${y}%`;
        const isCenter = x > 40 && x < 60;
        g.style.width = isCenter
          ? "clamp(28px, 3.4vw, 44px)"
          : "clamp(36px, 5.4vw, 74px)";
        g.style.aspectRatio = "1";
        if (isMobile && idx % 2 === 1) {
          g.style.display = "none";
        }
        heroGlassEl.appendChild(g);
        createdGlassNodes.push(g);
      });
    }

    // 3b. Drifting cherry blossom petals in CTA
    const createdPetals: HTMLElement[] = [];
    if (petalsEl) {
      for (let i = 0; i < 18; i++) {
        const p = document.createElement("span");
        p.className = "petal";
        const scale = (0.6 + Math.random() * 0.8).toFixed(2);
        const dx = `${Math.round(-80 + Math.random() * 160)}px`;
        const dur = `${(9 + Math.random() * 9).toFixed(2)}s`;
        const delay = `${(-Math.random() * 15).toFixed(2)}s`;
        p.style.left = `${(Math.random() * 100).toFixed(2)}%`;
        p.style.setProperty("--dx", dx);
        p.style.transform = `scale(${scale})`;
        p.style.animationDuration = dur;
        p.style.animationDelay = delay;
        petalsEl.appendChild(p);
        createdPetals.push(p);
      }
    }

    // 4. Native smooth anchor scrolling (no Lenis wheel-hijack lag across ScrollTrigger pins)
    const anchorHandlers: Array<[HTMLAnchorElement, (e: Event) => void]> = [];
    root.querySelectorAll<HTMLAnchorElement>('a[href^="#"]').forEach((anchor) => {
      const handler = (e: Event) => {
        const href = anchor.getAttribute("href");
        if (!href || href === "#") return;
        const target = root.querySelector<HTMLElement>(href);
        if (!target) return;
        e.preventDefault();
        target.scrollIntoView({ behavior: reduce ? "auto" : "smooth" });
      };
      anchor.addEventListener("click", handler);
      anchorHandlers.push([anchor, handler]);
    });

    const ctx = gsap.context(() => {
      if (!reduce) {
        createdSqNodes.forEach((sq) => {
          gsap.to(sq, {
            opacity: 1,
            duration: 1.2,
            yoyo: true,
            repeat: -1,
            delay: Math.random() * 4,
            repeatDelay: Math.random() * 3,
          });
        });
        createdGlassNodes.forEach((g) => {
          gsap.to(g, {
            opacity: 0.15,
            duration: 0.9,
            yoyo: true,
            repeat: -1,
            ease: "sine.inOut",
            delay: Math.random() * 3,
            repeatDelay: 1 + Math.random() * 3,
          });
        });
      } else {
        createdSqNodes.forEach((sq) => {
          sq.style.opacity = "0.65";
        });
      }

      const setupScroll = () => {
        // Hero parallax + pause offscreen 1080p hero video while scrolling
        const heroVid = root.querySelector<HTMLVideoElement>("#heroVideo");
        ScrollTrigger.create({
          trigger: "#hero",
          start: "top bottom",
          end: "bottom top",
          onLeave: () => heroVid?.pause(),
          onEnterBack: () => {
            void heroVid?.play().catch(() => {});
          },
        });
        gsap.to(".hero-copy", {
          yPercent: -55,
          ease: "none",
          scrollTrigger: {
            trigger: "#hero",
            start: "top top",
            end: "bottom top",
            scrub: true,
          },
        });
        root.querySelectorAll<HTMLElement>(".hero [data-par]").forEach((el) => {
          const par = Number(el.dataset.par || 0);
          gsap.to(el, {
            y: par * 2,
            ease: "none",
            scrollTrigger: {
              trigger: "#hero",
              start: "top top",
              end: "bottom top",
              scrub: true,
            },
          });
        });
        gsap.to(".hero-media", {
          yPercent: 8,
          ease: "none",
          scrollTrigger: {
            trigger: "#hero",
            start: "top top",
            end: "bottom top",
            scrub: true,
          },
        });

        // .reveal elements
        root.querySelectorAll<HTMLElement>(".reveal").forEach((el) => {
          gsap.from(el, {
            opacity: 0,
            y: 16,
            duration: 0.8,
            ease: "power3.out",
            scrollTrigger: {
              trigger: el,
              start: "top 85%",
              once: true,
            },
          });
        });

        // Word reveal for .split in stats, loop, cta
        root
          .querySelectorAll<HTMLElement>("#stats .split, #loop .split, #cta .split")
          .forEach((el) => {
            const words = el.querySelectorAll(".w");
            gsap.from(words, {
              opacity: 0,
              y: 22,
              filter: "blur(8px)",
              duration: 0.9,
              stagger: 0.06,
              ease: "power3.out",
              scrollTrigger: {
                trigger: el,
                start: "top 82%",
                once: true,
              },
            });
          });

        // Counters helper
        const cardValues = Array.from(
          root.querySelectorAll<HTMLElement>(".card b")
        );
        const setCounters = (p: number) => {
          cardValues.forEach((b) => {
            const to = Number(b.dataset.to || 0);
            const dec = Number(b.dataset.dec || 0);
            const suf = b.dataset.suf || "";
            b.textContent = `${(to * p).toFixed(dec)}${suf}`;
          });
        };

        const mm = gsap.matchMedia();

        mm.add("(min-width: 901px)", () => {
          gsap.from(".card", {
            y: 40,
            opacity: 0,
            stagger: 0.08,
            duration: 0.8,
            ease: "power3.out",
            scrollTrigger: {
              trigger: "#stats",
              start: "top 70%",
              once: true,
            },
          });

          const proxy = { p: 0 };
          gsap.to(proxy, {
            p: 1,
            duration: 1.15,
            ease: "power2.out",
            onUpdate: () => setCounters(proxy.p),
            scrollTrigger: {
              trigger: "#stats",
              start: "top 72%",
              once: true,
            },
          });

          const statsTl = gsap.timeline({
            scrollTrigger: {
              trigger: "#stats",
              start: "top top",
              end: "+=55%",
              pin: true,
              anticipatePin: 1,
              invalidateOnRefresh: true,
              scrub: 1,
            },
          });
          statsTl.fromTo(
            "#tree",
            { yPercent: 68 },
            { yPercent: 4, ease: "none" },
            0
          );
        });

        mm.add("(max-width: 900px)", () => {
          gsap.from(".card", {
            y: 30,
            opacity: 0,
            stagger: 0.08,
            duration: 0.7,
            ease: "power3.out",
            scrollTrigger: {
              trigger: ".cards",
              start: "top 85%",
              once: true,
            },
          });
          const proxy = { p: 0 };
          gsap.to(proxy, {
            p: 1,
            duration: 1.4,
            ease: "power2.out",
            onUpdate: () => setCounters(proxy.p),
            scrollTrigger: {
              trigger: ".cards",
              start: "top 80%",
              once: true,
            },
          });
          gsap.fromTo(
            "#tree",
            { yPercent: 40 },
            {
              yPercent: 0,
              ease: "none",
              scrollTrigger: {
                trigger: "#stats",
                start: "top bottom",
                end: "bottom bottom",
                scrub: true,
              },
            }
          );
        });

        mm.add("(min-width: 761px)", () => {
          gsap.from(".panel-in", {
            y: 100,
            opacity: 0,
            duration: 0.9,
            stagger: 0.1,
            ease: "power3.out",
            scrollTrigger: {
              trigger: "#loop",
              start: "top 65%",
              once: true,
            },
          });

          let lastIdx = 0;
          const loopTl = gsap.timeline({
            scrollTrigger: {
              trigger: "#loop",
              start: "top top",
              end: "+=90%",
              pin: true,
              anticipatePin: 1,
              invalidateOnRefresh: true,
              scrub: true,
              onUpdate: (self) => {
                const p = self.progress;
                const nextIdx = p < 0.34 ? 0 : p < 0.67 ? 1 : 2;
                if (nextIdx !== lastIdx) {
                  lastIdx = nextIdx;
                  activatePanelDom(nextIdx);
                }
              },
            },
          });
          loopStRef.current = loopTl.scrollTrigger ?? null;
          loopTl.fromTo(
            ".loop-cloud",
            { x: 0 },
            { x: 140, ease: "none" },
            0
          );
        });

        mm.add("(max-width: 760px)", () => {
          root.querySelectorAll<HTMLElement>(".panel").forEach((panel) => {
            gsap.from(panel.querySelectorAll(".num, .step"), {
              y: 40,
              opacity: 0,
              duration: 0.9,
              stagger: 0.1,
              ease: "power3.out",
              scrollTrigger: {
                trigger: panel,
                start: "top 85%",
                once: true,
              },
            });
          });
        });

        // CTA parallax + card reveal
        gsap.fromTo(
          "#ctaImg",
          { yPercent: -12 },
          {
            yPercent: 0,
            ease: "none",
            scrollTrigger: {
              trigger: "#cta",
              start: "top bottom",
              end: "bottom bottom",
              scrub: true,
            },
          }
        );
        gsap.from("#ctaCard", {
          y: 80,
          scale: 0.94,
          opacity: 0,
          filter: "blur(10px)",
          duration: 1.2,
          ease: "power3.out",
          scrollTrigger: {
            trigger: "#cta",
            start: "top 60%",
            once: true,
          },
        });

        ScrollTrigger.refresh();
      };

      // Intro animation
      if (reduce) {
        root.classList.remove("intro");
        gsap.set(appEl, { clearProps: "all" });
        if (backdropEl) backdropEl.style.display = "none";
        setupScroll();
      } else {
        document.documentElement.style.overflow = "hidden";
        const heroWords = root.querySelectorAll("#heroTitle .w");
        gsap.set(heroWords, { opacity: 0, y: 24, filter: "blur(10px)" });
        gsap.set(".hero-cta", { opacity: 0, y: 14 });
        gsap.set(".nav", { opacity: 0, y: -16 });

        const introTl = gsap.timeline({
          delay: 0.2,
          onComplete: () => {
            root.classList.remove("intro");
            gsap.set(appEl, { clearProps: "all" });
            document.documentElement.style.overflow = "";
            if (backdropEl) backdropEl.style.display = "none";
            if (!window.location.hash) window.scrollTo(0, 0);
            setupScroll();
          },
        });
        introTl
          .fromTo(
            appEl,
            { scale: 0.9, borderRadius: 28 },
            { scale: 1, borderRadius: 0, duration: 1.25, ease: "expo.inOut" }
          )
          .to(
            ".nav",
            { opacity: 1, y: 0, duration: 0.75, ease: "power3.out" },
            "-=0.45"
          )
          .to(
            heroWords,
            {
              opacity: 1,
              y: 0,
              filter: "blur(0px)",
              duration: 0.9,
              stagger: 0.06,
              ease: "power3.out",
            },
            "-=0.6"
          )
          .to(
            ".hero-cta",
            { opacity: 1, y: 0, duration: 0.65, ease: "power3.out" },
            "-=0.5"
          )
          .from(
            ".cloud-l",
            { x: -120, opacity: 0, duration: 1.4, ease: "power3.out" },
            0.35
          )
          .from(
            ".cloud-r",
            { x: 120, opacity: 0, duration: 1.4, ease: "power3.out" },
            0.35
          )
          .from(
            "#heroGlass .glass",
            {
              opacity: 0,
              scale: 0.6,
              duration: 0.55,
              stagger: { each: 0.05, from: "random" },
              ease: "back.out(2)",
            },
            "-=0.9"
          );
      }
    }, root);

    const onLoadRefresh = () => ScrollTrigger.refresh();
    window.addEventListener("load", onLoadRefresh);

    return () => {
      if (prevScrollRestoration && "scrollRestoration" in window.history) {
        window.history.scrollRestoration = prevScrollRestoration;
      }
      window.removeEventListener("load", onLoadRefresh);
      anchorHandlers.forEach(([anchor, fn]) =>
        anchor.removeEventListener("click", fn)
      );
      document.documentElement.style.overflow = "";
      loopStRef.current = null;
      ctx.revert();
      ScrollTrigger.getAll().forEach((st) => st.kill());
      createdSqNodes.forEach((n) => n.remove());
      createdGlassNodes.forEach((n) => n.remove());
      createdPetals.forEach((n) => n.remove());
      restorers.forEach((r) => r());
    };
  }, []);

  return (
    <div ref={rootRef} className="petalyx-root intro">
      <link
        rel="stylesheet"
        href="https://fonts.googleapis.com/css2?family=Inter+Tight:ital,wght@0,400;0,500;0,600;0,700;1,400;1,500&display=swap"
      />

      <div ref={backdropRef} className="backdrop" aria-hidden="true" />

      <div id="app" ref={appRef}>
        {/* 1. HERO */}
        <section className="hero" id="hero">
          <nav className="nav" aria-label="Primary navigation">
            <a
              href="#hero"
              className="brand"
              aria-label="Dukaan Saathi home"
            >
              <img
                src="/dukaan-saathi-dp.png"
                alt="Dukaan Saathi"
                className="brand-logo"
              />
              <span>Dukaan Saathi</span>
            </a>
            <Link href="/voice" className="btn">
              Try Agent
            </Link>
          </nav>

          <div className="cloud cloud-l" data-par="-60">
            <img src={CLOUD_A} alt="" className="drift-a" />
          </div>
          <div className="cloud cloud-r" data-par="-90">
            <img src={CLOUD_B} alt="" className="drift-b" />
          </div>

          <div className="hero-copy">
            <h1 id="heroTitle" className="split">
              Voice billing &amp; Khata for
              <br />
              your <em>kirana store.</em>
            </h1>
            <Link href="/voice" className="btn btn-lg hero-cta">
              Try Agent
            </Link>
          </div>

          <div className="hero-media">
            <video
              id="heroVideo"
              autoPlay
              muted
              loop
              playsInline
              preload="auto"
              poster={HERO_POSTER}
              src={HERO_VIDEO}
            />
          </div>

          <div
            ref={heroGlassRef}
            className="hero-glass"
            id="heroGlass"
            aria-hidden="true"
          />
        </section>

        {/* 2. STATS */}
        <section className="stats" id="stats">
          <div className="sq-field" data-count="22" aria-hidden="true" />

          <div className="tree-wrap">
            <img
              id="tree"
              src={TREE}
              alt="Cherry blossom tree"
              className="tree"
            />
          </div>

          <div className="stats-inner">
            <span className="pill reveal">Kirana-Ready Stack</span>
            <h2 className="h2 split">
              9 Indian languages, 35+ live SKUs,
              <br />
              zero manual bahi-khata math.
            </h2>

            <div className="cards">
              {STATS_CARDS.map((c) => (
                <div className="card" key={c.label}>
                  <span>{c.label}</span>
                  <b data-to={c.to} data-dec={c.dec} data-suf={c.suf}>
                    {c.initial}
                  </b>
                </div>
              ))}
            </div>
            <div className="cards-shadow" aria-hidden="true" />

            <div className="logos-wrap">
              <div className="band" id="band" aria-hidden="true" />
              <div className="logos" aria-label="Powered by">
                <span className="logo-item">
                  <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
                    <circle cx="6" cy="10" r="2.2" fill="currentColor" />
                    <path
                      d="M11 4.5a5.5 5.5 0 0 1 0 11M14.5 2a9 9 0 0 1 0 16"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                    />
                  </svg>
                  LiveKit
                </span>
                <span className="logo-item light">Sarvam AI</span>
                <span className="logo-item">NVIDIA</span>
                <span className="logo-item light">Lyzr</span>
                <span className="logo-item">OpenAI</span>
                <span className="logo-item">Razorpay</span>
              </div>
            </div>
          </div>
        </section>

        {/* 3. HUMAN-IN-THE-LOOP SCROLL ACCORDION */}
        <section className="loop" id="loop">
          <div className="loop-cloud" data-par="-50" aria-hidden="true">
            <img src={CLOUD_A} alt="" className="drift-a" />
            <div
              className="glass"
              style={{ left: "6%", top: "30%", width: "15%", aspectRatio: "1" }}
            />
            <div
              className="glass"
              style={{ left: "23%", top: "58%", width: "13%", aspectRatio: "1" }}
            />
            <div
              className="glass"
              style={{ left: "38%", top: "24%", width: "13%", aspectRatio: "1" }}
            />
          </div>

          <div className="loop-head">
            <span className="pill reveal">Human-in-the-loop Khata</span>
            <h2 className="h2 split">
              Shopkeepers stay in
              <br />
              100% control.
            </h2>
          </div>

          <div className="track" id="track">
            {LOOP_STEPS.map((step, idx) => (
              <button
                type="button"
                key={step.num}
                ref={(el) => {
                  panelRefs.current[idx] = el;
                }}
                aria-label={`Step ${step.num}: ${step.title}`}
                aria-expanded={idx === 0}
                className={`panel${idx === 0 ? " is-active" : ""}`}
                onFocus={() => activatePanelDom(idx)}
                onClick={() => {
                  activatePanelDom(idx);
                  const st = loopStRef.current;
                  if (st && window.innerWidth > 760) {
                    const targets = [0.15, 0.5, 0.85];
                    window.scrollTo({
                      top: st.start + (st.end - st.start) * targets[idx],
                      behavior: "smooth",
                    });
                  }
                }}
              >
                <div className="panel-in">
                  <span className="num" style={{ color: step.colorVar }}>
                    {step.num}
                  </span>
                  <div className="step">
                    <img src={step.cloud} alt="" className="mini-cloud" />
                    <h3>{step.title}</h3>
                    <p>{step.body}</p>
                  </div>
                </div>
              </button>
            ))}
          </div>
        </section>

        {/* 4. CTA */}
        <section className="cta" id="cta">
          <div className="sq-field" data-count="16" aria-hidden="true" />

          <div className="cta-img">
            <img
              id="ctaImg"
              src={NIGHT}
              alt="Moonlit cherry blossom valley"
            />
          </div>

          <div
            ref={petalsRef}
            className="petals"
            id="petals"
            aria-hidden="true"
          />

          <div id="ctaCard">
            <span className="pill">Ready at the counter</span>
            <h2 className="h2 split">
              Every order billed cleanly,
              <br />
              zero ledger errors.
            </h2>
            <p className="reveal">
              Open the live Voice Counter to test Hindi &amp; Hinglish ordering,
              Khata credit checks, and Telegram QR reminders.
            </p>
            <Link href="/voice" className="btn reveal">
              Try Agent
            </Link>
          </div>
        </section>

        {/* 5. INTERACTIVE FUZZY CRITTER FOOTER */}
        <FuzzyCritterFooter
          wordmark="Dukaan Saathi"
          name="Dukaan Saathi"
          tagline="Voice ordering, live inventory & deterministic Khata for Indian kirana stores."
          copyright="© 2026 Dukaan Saathi"
          columns={[
            {
              title: "Product",
              links: [
                { label: "Try Agent", href: "/" },
                { label: "Store Dashboard", href: "/dashboard" },
                { label: "Telegram Bot", href: "https://t.me/DukaanSaathi_Bot" },
              ],
            },
            {
              title: "How it works",
              links: [
                { label: "Voice Loop", href: "#loop" },
                { label: "Store Metrics", href: "#stats" },
                { label: "Overview", href: "#hero" },
              ],
            },
            {
              title: "Engineering",
              links: [
                { label: "GitHub", href: "https://github.com/subhwastaken/dukaan-saathi" },
                { label: "Counter App", href: "/" },
              ],
            },
          ]}
          legal={[
            { label: "Try Agent", href: "/" },
            { label: "Dashboard", href: "/dashboard" },
          ]}
          critters={[
            { shape: "cloud", colors: ["#2F4F18", "#9DC642"], eyes: "pills", size: 1.05 },
            { shape: "flower", colors: ["#B03A6B", "#FF9EC4"], eyes: "big", size: 1.15 },
            { shape: "cube", colors: ["#8A4A10", "#F0A24C"], eyes: "short", size: 0.92 },
            { shape: "bean", colors: ["#3E5C1B", "#BEE162"], eyes: "dashes", size: 1.0 },
            { shape: "puff", colors: ["#7D3C98", "#E6B8FF"], eyes: "pills", size: 1.05 },
          ]}
        />
      </div>
    </div>
  );
}
