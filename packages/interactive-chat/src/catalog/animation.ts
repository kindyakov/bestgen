import { componentId, markChildRef } from "@a2ui/web_core/v1_0";
import { z } from "zod";
import type { surfaceComponents } from "../message";

export const durationPath = "/duration";
export const directionPath = "/direction";
export const smoothPath = "/smooth";

const binding = <T extends string>(path: T) =>
  z.union([
    z.object({ path: z.literal(path) }).strict(),
    z.object({ "@path": z.literal(path) }).strict(),
  ]);

const label = z.string().trim().min(1).max(300);
const duration = z.number().finite().min(0.1).max(5);
export const motionDirections = ["left", "right", "up", "down"] as const;
const motionDirection = z.enum(motionDirections);
const range = z
  .object({
    label,
    min: duration,
    max: duration,
    step: z.number().finite().min(0.01).max(5),
    value: binding(durationPath).describe("Bind to $/duration, the movement time in seconds."),
  })
  .strict();

export const animationFields = {
  Row: {
    name: "Row",
    schema: z
      .object({
        children: markChildRef(z.array(componentId()).min(1), "child-list"),
        motionScene: z
          .string()
          .trim()
          .min(1)
          .max(200)
          .optional()
          .describe("Target scene ID. Adds a local animation example to the row."),
      })
      .strict(),
  },
  Slider: { name: "Slider", schema: range },
  NumberField: { name: "NumberField", schema: range },
  Select: {
    name: "Select",
    schema: z
      .object({
        label,
        options: z
          .array(z.object({ label, value: motionDirection }).strict())
          .min(1)
          .max(4),
        value: binding(directionPath).describe("Bind to $/direction."),
      })
      .strict(),
  },
  Switch: {
    name: "Switch",
    schema: z.object({ label, value: binding(smoothPath).describe("Bind to $/smooth.") }).strict(),
  },
} as const;

export const animationBindings = z
  .object({
    duration: binding(durationPath),
    direction: binding(directionPath),
    smooth: binding(smoothPath),
  })
  .strict();

const animationValues = z
  .object({ duration: z.number().finite(), direction: motionDirection, smooth: z.boolean() })
  .strict();
export type AnimationValues = z.infer<typeof animationValues>;

export function readAnimationValues(input: unknown) {
  return animationValues.safeParse(input).data;
}

export function animationForm(nodes: ReturnType<typeof surfaceComponents>) {
  const rows = nodes.filter(
    ({ component, motionScene }) => component === "Row" && motionScene !== undefined,
  );
  if (!rows.length) return undefined;
  if (rows.length !== 1) throw new Error("Укажи одну целевую сцену анимации.");
  const [{ motionScene }] = rows;
  const scene = animationFields.Row.schema.shape.motionScene.unwrap().parse(motionScene);

  function field<T>(name: string, schema: z.ZodType<T>): T {
    const [node, ...others] = nodes.filter(({ component }) => component === name);
    if (!node || others.length) throw new Error(`Добавь ровно один компонент ${name}.`);
    const { id: _id, component: _component, ...props } = node;
    return schema.parse(props);
  }
  const { min, max, step } = field("Slider", range);
  const number = field("NumberField", range);
  if (
    min >= max ||
    !onStep(max, min, step) ||
    min !== number.min ||
    max !== number.max ||
    step !== number.step
  )
    throw new Error("Задай одинаковые допустимые границы и шаг для Slider и NumberField.");
  const { options } = field("Select", animationFields.Select.schema);
  field("Switch", animationFields.Switch.schema);
  if (new Set(options.map(({ value }) => value)).size !== options.length)
    throw new Error("У каждого направления должно быть своё значение.");

  function validate(input: unknown) {
    const values = animationValues.parse(input);
    const { duration, direction } = values;
    if (duration < min || duration > max || !onStep(duration, min, step))
      throw new Error("Выберите допустимую длительность анимации.");
    const option = options.find(({ value }) => direction === value);
    if (!option) throw new Error("Выберите направление анимации из карточки.");
    return { values, option };
  }

  return {
    scene,
    validate,
    replyText(instruction: string, input: unknown) {
      const { values, option } = validate(input);
      return [
        instruction,
        `Сцена: ${scene}`,
        `Длительность: ${values.duration} с`,
        `Направление: ${option.label} (${values.direction})`,
        `Плавность: ${values.smooth ? "включена" : "выключена"}`,
      ].join("\n");
    },
  };
}

function onStep(value: number, min: number, step: number) {
  const steps = (value - min) / step;
  return Math.abs(steps - Math.round(steps)) < 1e-8;
}
