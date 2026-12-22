import { isReduced } from "./motion";

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  age: number;
  size: number;
}
interface Burst {
  /** Radians. -PI / 2 is straight up. */
  angle?: number;
  spread?: number;
  speed?: number;
  life?: number;
  size?: number;
}

const GRAVITY = 900;
const LIMIT = 160;

/**
 * Sparks on one small canvas. The loop runs only while something is alive, on screen and in a
 * visible tab, and there is a hard cap, so the effect can never grow into a cost.
 */
export class SparkField {
  private readonly context: CanvasRenderingContext2D | null;
  private readonly seen: IntersectionObserver;
  private readonly resized: ResizeObserver;
  private sparks: Spark[] = [];
  private frame = 0;
  private last = 0;
  private onScreen = true;
  private colors = { white: "#fff", hot: "#f60" };
  /** Drawn every frame while set, for example the falling stream of the hero. Return false to end it. */
  private painter: ((context: CanvasRenderingContext2D, now: number) => boolean) | null = null;

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.context = canvas.getContext("2d");
    this.resized = new ResizeObserver(() => this.measure());
    this.resized.observe(canvas);
    this.seen = new IntersectionObserver(([entry]) => {
      this.onScreen = !!entry?.isIntersecting;
      if (this.onScreen) this.wake();
      else this.clear();
    });
    this.seen.observe(canvas);
    document.addEventListener("visibilitychange", this.onVisibility);
    this.measure();
  }

  get alive() {
    return this.sparks.length;
  }

  /** Coordinates are relative to the canvas. */
  burst(x: number, y: number, count: number, { angle = -Math.PI / 2, spread = 1.1, speed = 260, life = 0.7, size = 2 }: Burst = {}) {
    if (isReduced() || !this.onScreen || document.hidden) return;
    const room = Math.min(count, LIMIT - this.sparks.length);
    for (let i = 0; i < room; i++) {
      const direction = angle + (Math.random() - 0.5) * 2 * spread;
      const pace = speed * (0.35 + Math.random() * 0.9);
      this.sparks.push({
        x: x + (Math.random() - 0.5) * 6,
        y: y + (Math.random() - 0.5) * 4,
        vx: Math.cos(direction) * pace,
        vy: Math.sin(direction) * pace,
        life: life * (0.5 + Math.random() * 0.8),
        age: 0,
        size: size * (0.5 + Math.random() * 0.8),
      });
    }
    this.wake();
  }

  /** A burst in page coordinates, spread along the top edge of an element. */
  burstFrom(element: Element, count: number, options?: Burst) {
    const box = element.getBoundingClientRect();
    const origin = this.canvas.getBoundingClientRect();
    const groups = 6;
    for (let i = 0; i < groups; i++)
      this.burst(box.left - origin.left + (box.width * (i + 0.5)) / groups, box.top - origin.top, Math.ceil(count / groups), options);
  }

  paint(painter: NonNullable<SparkField["painter"]>) {
    if (isReduced()) return;
    this.painter = painter;
    this.wake();
  }

  /** Ends the painter and removes what is in the air, for a replay or when leaving. */
  stop() {
    this.painter = null;
    this.clear();
  }

  clear() {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.sparks = [];
    this.context?.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }

  destroy() {
    this.stop();
    this.seen.disconnect();
    this.resized.disconnect();
    document.removeEventListener("visibilitychange", this.onVisibility);
  }

  private readonly onVisibility = () => (document.hidden ? this.clear() : this.wake());

  private measure() {
    const scale = Math.min(devicePixelRatio || 1, 1.5);
    this.canvas.width = Math.round(this.canvas.clientWidth * scale);
    this.canvas.height = Math.round(this.canvas.clientHeight * scale);
    this.context?.setTransform(scale, 0, 0, scale, 0, 0);
  }

  private wake() {
    if (this.frame || !this.context || !this.onScreen || document.hidden || (!this.sparks.length && !this.painter)) return;
    const style = getComputedStyle(this.canvas);
    this.colors = { white: style.getPropertyValue("--molten-high") || "#ffc5a1", hot: style.getPropertyValue("--molten") || "#ff6a2b" };
    this.last = performance.now();
    this.frame = requestAnimationFrame(this.tick);
  }

  private readonly tick = (now: number) => {
    const context = this.context!;
    // A long gap means the page was busy or asleep. Do not let sparks jump.
    const step = Math.min((now - this.last) / 1000, 0.034);
    this.last = now;
    context.clearRect(0, 0, this.canvas.clientWidth, this.canvas.clientHeight);
    if (this.painter && !this.painter(context, now)) this.painter = null;

    context.lineCap = "round";
    this.sparks = this.sparks.filter((spark) => (spark.age += step) < spark.life);
    for (const spark of this.sparks) {
      spark.vy += GRAVITY * step;
      spark.vx *= 1 - 1.6 * step;
      spark.x += spark.vx * step;
      spark.y += spark.vy * step;
      const left = 1 - spark.age / spark.life;
      context.globalAlpha = Math.min(1, left * 1.8);
      context.strokeStyle = left > 0.72 ? this.colors.white : this.colors.hot;
      context.lineWidth = spark.size * (0.4 + left * 0.6);
      context.beginPath();
      context.moveTo(spark.x, spark.y);
      context.lineTo(spark.x - spark.vx * 0.022, spark.y - spark.vy * 0.022);
      context.stroke();
    }
    context.globalAlpha = 1;
    this.frame = this.sparks.length || this.painter ? requestAnimationFrame(this.tick) : 0;
  };
}
