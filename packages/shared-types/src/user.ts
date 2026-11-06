import { z } from "zod";

export const CreateUserSchema = z.object({
  name: z.string().min(1),
  login: z.string().min(1),
  password: z.string().min(6),
  pin: z
    .string()
    .regex(/^\d{4,6}$/)
    .optional(),
  roleName: z.string().min(1),
});

export type CreateUserInput = z.infer<typeof CreateUserSchema>;
