import { z } from '@hono/zod-openapi';
import { LIMITS, localDateSchema, startedAtSchema } from './contracts';
export { workoutDeleteSchema as bodyDeleteSchema } from './workouts';

export const BODY_LIMIT = 2000;
export const bodyFatMethods = ['bia', 'dxa', 'skinfold', 'other'] as const;
const amount = z
  .number()
  .positive('测量值须大于 0')
  .max(1000, '测量值不得超过 1000')
  .nullable();
const fields = z.strictObject({
  localDate: localDateSchema.refine((v) => v < '9999-12-31', '日期范围超限'),
  localTime: z
    .string()
    .regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/)
    .nullable(),
  weightKg: amount,
  bodyFatPercent: z
    .number()
    .positive('体脂率须大于 0%')
    .lt(100, '体脂率须小于 100%')
    .nullable(),
  waistCm: amount,
  skeletalMuscleKg: amount,
  bodyFatMethod: z.enum(bodyFatMethods).nullable(),
  notes: z.string().max(LIMITS.notes).nullable(),
});

function check(v: z.infer<typeof fields>, ctx: z.RefinementCtx) {
  if (
    [v.weightKg, v.bodyFatPercent, v.waistCm, v.skeletalMuscleKg].every(
      (n) => n === null,
    )
  )
    ctx.addIssue({
      code: 'custom',
      path: ['weightKg'],
      message: '请至少填写一项测量值',
    });
  if (
    v.weightKg !== null &&
    v.skeletalMuscleKg !== null &&
    v.skeletalMuscleKg > v.weightKg
  )
    ctx.addIssue({
      code: 'custom',
      path: ['skeletalMuscleKg'],
      message: '骨骼肌量不能大于体重',
    });
  if (v.bodyFatMethod && v.bodyFatPercent === null)
    ctx.addIssue({
      code: 'custom',
      path: ['bodyFatPercent'],
      message: '选择体脂测量方法时请填写体脂率',
    });
}

// Omitted input fields become null. Reads and backups must contain every field.
export const bodyInputSchema = fields
  .extend({
    localTime: fields.shape.localTime.default(null),
    weightKg: amount.default(null),
    waistCm: amount.default(null),
    skeletalMuscleKg: amount.default(null),
    bodyFatPercent: fields.shape.bodyFatPercent.default(null),
    bodyFatMethod: fields.shape.bodyFatMethod.default(null),
    notes: fields.shape.notes.default(null),
  })
  .superRefine(check);

export const bodyMeasurementSchema = fields
  .extend({
    id: z.string().uuid(),
    version: z.number().int().positive(),
    createdAt: startedAtSchema,
    updatedAt: startedAtSchema,
  })
  .superRefine(check);

export const bodyQuerySchema = z.strictObject({
  from: localDateSchema.optional(),
  to: localDateSchema.optional(),
});
export const agentBodyQuerySchema = bodyQuerySchema.extend({
  includeNotes: z.enum(['true', 'false']).default('false'),
});
export const bodyListSchema = z.object({
  data: z.array(bodyMeasurementSchema).max(BODY_LIMIT),
  meta: z.object({
    requestId: z.string(),
    from: localDateSchema,
    to: localDateSchema,
  }),
});
export const bodyResponseSchema = z.object({
  data: bodyMeasurementSchema,
  meta: z.object({ requestId: z.string(), replayed: z.boolean().optional() }),
});
export type BodyMeasurement = z.infer<typeof bodyMeasurementSchema>;
export type BodyInput = z.infer<typeof bodyInputSchema>;
