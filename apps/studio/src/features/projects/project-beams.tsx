import { useEffect, useRef } from "react";

type Point = { x: number; y: number };
type Direction = "right" | "left" | "down" | "up";

const directions = {
  right: { x: 1, y: 0, angle: 0 },
  left: { x: -1, y: 0, angle: 180 },
  down: { x: 0, y: 1, angle: 90 },
  up: { x: 0, y: -1, angle: -90 },
} as const;

type Flight = { origin: Point; direction: Direction; speed: number; start: number };

function arrival(flight: Flight, point: Point) {
  const axis = directions[flight.direction];
  const distance = (point.x - flight.origin.x) * axis.x + (point.y - flight.origin.y) * axis.y;
  return distance < 0 ? Infinity : flight.start + distance / flight.speed;
}

export function ProjectBeams() {
  const grid = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const surface = grid.current!;
    const page = surface.closest(".project-launch")!;
    const motion = window.matchMedia("(prefers-reduced-motion: no-preference)");
    const flights = new Set<Flight>();
    const rows: number[] = [];
    const columns: number[] = [];
    let timer: number;

    function gridLine(pool: number[], extent: number) {
      if (!pool.length) {
        const count = Math.max(1, Math.floor((extent - 20) / 17));
        for (let i = 1; i <= count; i++) pool.push(2 + i * 17);
      }
      return pool.splice(Math.floor(Math.random() * pool.length), 1)[0]!;
    }

    function flash(point: Point, delay: number) {
      const spark = document.createElement("i");
      spark.className = "launch-beam-flash";
      spark.style.left = point.x + "px";
      spark.style.top = point.y + "px";
      surface.append(spark);
      const light = spark.animate(
        [
          { opacity: 1, transform: "scale(.45)" },
          { opacity: 0.9, transform: "scale(1)", offset: 0.24 },
          { opacity: 0, transform: "scale(1.5)" },
        ],
        { duration: 230, delay },
      );
      const particleCount = 12;
      for (let i = 0; i < particleCount; i++) {
        const particle = document.createElement("i");
        particle.className = "launch-beam-particle";
        const angle = ((i + Math.random() * 0.55) / particleCount) * Math.PI * 2;
        const radius = 62 + Math.random() * 62;
        const size = 2 + Math.floor(Math.random() * 3);
        Object.assign(particle.style, {
          left: point.x - size / 2 + "px",
          top: point.y - size / 2 + "px",
          width: size + "px",
          height: size + "px",
          color: i % 3 === 0 ? "var(--beam-b, #70ffce)" : "var(--beam-a, #dcff42)",
        });
        particle.style.setProperty("--trail-angle", angle + "rad");
        particle.style.setProperty("--trail-length", size * 4 + "px");
        surface.append(particle);
        const dx = Math.cos(angle) * radius,
          dy = Math.sin(angle) * radius;
        const burst = particle.animate(
          [
            { transform: "translate(0, 0)", opacity: 1 },
            { transform: `translate(${dx * 0.75}px, ${dy * 0.75}px)`, opacity: 0.95, offset: 0.45 },
            { transform: `translate(${dx}px, ${dy}px) scale(.5)`, opacity: 0 },
          ],
          { duration: 470 + Math.random() * 180, delay },
        );
        burst.onfinish = () => particle.remove();
      }
      light.onfinish = () => spark.remove();
    }

    function launch(origin: Point, direction: Direction, speed: number, delay = 0) {
      const axis = directions[direction];
      const width = surface.clientWidth;
      const height = surface.clientHeight;
      const length = axis.x
        ? axis.x > 0
          ? width - origin.x
          : origin.x
        : axis.y > 0
          ? height - origin.y
          : origin.y;
      const lane = document.createElement("div");
      lane.className = "launch-beam-lane";
      Object.assign(lane.style, {
        left: origin.x + "px",
        top: origin.y - 3 + "px",
        width: length + "px",
        transform: `rotate(${axis.angle}deg)`,
        color: axis.x ? "var(--beam-a, #b6ff20)" : "var(--beam-b, #45ffc3)",
      });
      const head = document.createElement("span");
      head.className = "launch-beam-head";
      const tail = document.createElement("i");
      tail.className = "launch-beam-tail";
      head.append(tail);
      lane.append(head);
      surface.append(lane);
      const tailLength = tail.getBoundingClientRect();
      const reach = Math.max(tailLength.width, tailLength.height);
      const distance = length + reach + 16;
      tail.animate([{ transform: "scaleX(0)" }, { transform: "scaleX(1)" }], {
        duration: reach / speed,
        delay: delay + 4 / speed,
        fill: "both",
      });
      const animation = head.animate(
        [
          { transform: "translateX(-4px)", opacity: 1 },
          { transform: `translateX(${distance}px)`, opacity: 1 },
        ],
        { duration: (distance + 4) / speed, delay },
      );
      head.style.opacity = "0";
      const now = performance.now();
      const flight = { origin, direction, speed, start: now + delay + 4 / speed };
      for (const other of flights) {
        if (Boolean(axis.x) === Boolean(directions[other.direction].x)) continue;
        const point = axis.x
          ? { x: other.origin.x, y: origin.y }
          : { x: origin.x, y: other.origin.y };
        const time = arrival(flight, point);
        if (
          Number.isFinite(time) &&
          time >= now &&
          Math.abs(time - arrival(other, point)) * Math.max(speed, other.speed) <= 6
        ) {
          flash(point, time - now);
        }
      }
      flights.add(flight);
      animation.onfinish = () => {
        flights.delete(flight);
        lane.remove();
      };
    }

    function ambient() {
      if (!motion.matches || document.hidden) return;
      const w = surface.clientWidth,
        h = surface.clientHeight;
      const x = gridLine(columns, w),
        y = gridLine(rows, h);
      const right = Math.random() < 0.5,
        down = Math.random() < 0.5;
      const horizontal = { x: right ? 0 : w, y };
      const vertical = { x, y: down ? 0 : h };
      const sx = (w + 240) / 2100,
        sy = (h + 240) / 1950;
      if (Math.random() < 0.65) {
        const tx = (Math.abs(horizontal.x - x) + 4) / sx;
        const ty = (Math.abs(vertical.y - y) + 4) / sy;
        launch(horizontal, right ? "right" : "left", sx, Math.max(0, ty - tx));
        launch(vertical, down ? "down" : "up", sy, Math.max(0, tx - ty));
      } else if (Math.random() < 0.5) {
        launch(horizontal, right ? "right" : "left", sx);
      } else {
        launch(vertical, down ? "down" : "up", sy);
      }
      timer = window.setTimeout(ambient, 1600 + Math.random() * 2600);
    }

    function click(event: Event) {
      if (!motion.matches || !(event instanceof MouseEvent) || event.target !== page) return;
      const box = surface.getBoundingClientRect();
      const direction = (["right", "left", "down", "up"] as const)[Math.floor(Math.random() * 4)]!;
      const extent = directions[direction].x ? box.width : box.height;
      launch(
        { x: event.clientX - box.left, y: event.clientY - box.top },
        direction,
        (extent + 240) / 2100,
      );
    }

    function reset() {
      clearTimeout(timer);
      surface.getAnimations({ subtree: true }).forEach((a) => a.cancel());
      surface.replaceChildren();
      flights.clear();
      if (motion.matches && !document.hidden) {
        timer = window.setTimeout(ambient, 300 + Math.random() * 1200);
      }
    }
    const resize = new ResizeObserver(() => {
      rows.length = 0;
      columns.length = 0;
    });
    resize.observe(surface);
    page.addEventListener("click", click);
    motion.addEventListener("change", reset);
    document.addEventListener("visibilitychange", reset);
    reset();
    return () => {
      clearTimeout(timer);
      resize.disconnect();
      page.removeEventListener("click", click);
      motion.removeEventListener("change", reset);
      document.removeEventListener("visibilitychange", reset);
      surface.replaceChildren();
    };
  }, []);

  return <div ref={grid} className="launch-beam-grid" />;
}
